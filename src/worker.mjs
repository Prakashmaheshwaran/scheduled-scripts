import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { access, mkdir, open, readdir, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { cronIntervals, parseCron } from './cron.mjs'
import { scopeContext, scopeTags } from './scope.mjs'

const exec = promisify(execFile)
const agents = join(homedir(), 'Library', 'LaunchAgents')
const privateDir = join(homedir(), 'Library', 'Application Support', 'Orca Scheduled Scripts')
const prefix = 'dev.orca-scheduled-scripts.'
const validId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const domain = () => `gui/${process.getuid()}`
const ctl = (...args) => exec('/bin/launchctl', args)
const plist = (id, paused) => join(paused ? privateDir : agents, `${prefix}${id}.plist`)
const logPath = id => join(privateDir, `${id}.log`)
const historyDir = id => join(privateDir, 'history', id)
const validRun = /^[0-9]{10,}-[A-Za-z0-9]{8}$/
// Embed the recorder in the LaunchAgent so runs never depend on Orca's install path.
// All user-controlled values are positional arguments, never shell source.
const recorder = `umask 077
start=$(/bin/date +%s)
run=$(/usr/bin/mktemp -d "$1/$start-XXXXXXXX") || exit 1
(
  cd "$(/usr/bin/dirname "$3")" || exit 1
  "$2" "$3"
) >"$run/output" 2>&1
code=$?
printf '%s %s\\n' "$(/bin/date +%s)" "$code" >"$run/result.tmp" && /bin/mv "$run/result.tmp" "$run/result"
exit "$code"`

async function runIds(id) {
  const keys = (await names(historyDir(id))).filter(name => validRun.test(name)).sort().reverse()
  // A manual retry can start in the same second as the previous run.
  for (let start = 0; start < keys.length;) {
    let end = start + 1
    while (end < keys.length && keys[end].split('-')[0] === keys[start].split('-')[0]) end++
    if (end-start > 1) {
      const group = await Promise.all(keys.slice(start,end).map(async key => ({
        key, time:(await stat(join(historyDir(id),key))).birthtimeMs
      })))
      keys.splice(start,group.length,...group.sort((a,b) => b.time-a.time).map(item => item.key))
    }
    start = end
  }
  return keys
}
async function runInfo(id, key, running) {
  const started = Number(key.split('-')[0])
  try {
    const text = await readFile(join(historyDir(id),key,'result'), 'utf8')
    const [ended, code] = text.trim().split(' ').map(Number)
    return {key, started, duration: Math.max(0,ended-started), code, status: code ? 'Failed' : 'Succeeded'}
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
    return {key, started, duration:null, code:null, status:running ? 'Running' : 'Interrupted'}
  }
}
async function history({id}) {
  if (!validId.test(id)) throw Error('Invalid schedule ID.')
  const keys = await runIds(id)
  const running = /^\s*state = running$/m.test(await status(id))
  return Promise.all(keys.slice(0,50).map((key,i) => runInfo(id,key,i===0 && running)))
}

export function calendar(cadence, time) {
  if (cadence === 'custom') return cronIntervals(time)
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw Error('Enter a time as HH:MM (24-hour clock).')
  const [Hour, Minute] = time.split(':').map(Number)
  if (cadence === 'hourly') return { Minute }
  if (cadence === 'daily') return { Hour, Minute }
  if (cadence === 'weekdays') return [1, 2, 3, 4, 5].map(Weekday => ({ Weekday, Hour, Minute }))
  throw Error('Choose a supported schedule.')
}

const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
function xml(value) {
  if (typeof value === 'string') return `<string>${escape(value)}</string>`
  if (typeof value === 'number') return `<integer>${value}</integer>`
  if (Array.isArray(value)) return `<array>${value.map(xml).join('')}</array>`
  return `<dict>${Object.entries(value).map(([k,v]) => `<key>${k}</key>${xml(v)}`).join('')}</dict>`
}

async function names(dir) {
  try { return await readdir(dir) } catch (e) { if (e.code === 'ENOENT') return []; throw e }
}
async function status(id) {
  try { return (await ctl('print', `${domain()}/${prefix}${id}`)).stdout }
  catch (e) { if (/could not find service/i.test(e.stderr)) return ''; throw e }
}
export async function list(scope = {}) {
  if (process.platform !== 'darwin') throw Error('Scheduled Scripts requires macOS.')
  const rows = []
  for (const paused of [false, true]) {
    for (const name of await names(paused ? privateDir : agents)) {
      const id = name.slice(prefix.length, -6)
      if (!name.startsWith(prefix) || !name.endsWith('.plist') || !validId.test(id)) continue
      const { stdout } = await exec('/usr/bin/plutil', ['-convert', 'json', '-o', '-', plist(id, paused)])
      const job = JSON.parse(stdout)
      const tags = job.Comment?.startsWith('scheduled-scripts:') ? JSON.parse(job.Comment.slice('scheduled-scripts:'.length)) : {}
      if ((scope?.projectId && scope.projectId !== tags.projectId) || (scope?.botId && scope.botId !== tags.botId)) continue
      const spec = job.StartCalendarInterval
      const clock = Array.isArray(spec) ? spec[0] : spec
      const text = paused ? '' : await status(id)
      const running = /^\s*state = running$/m.test(text)
      const exit = text.match(/^\s*last exit code = (\d+)/m)?.[1]
      const signal = text.match(/^\s*last terminating signal = (.+)/m)?.[1]
      const cron = typeof tags.cron === 'string' ? tags.cron : ''
      const cadence = cron ? 'custom' : Array.isArray(spec) ? 'weekdays' : clock?.Hour === undefined ? 'hourly' : 'daily'
      const time = cron || [clock?.Hour ?? 0, clock?.Minute ?? 0].map(n => String(n).padStart(2, '0')).join(':')
      const args = job.ProgramArguments
      const recorded = args[0] === '/bin/sh' && args[3] === 'scheduled-scripts'
      const [python, script] = recorded ? args.slice(5) : args
      const [latest] = await runIds(id)
      const last = latest && await runInfo(id,latest,running)
      const outcome = last?.status || (signal ? `Signal ${signal}` : exit === undefined ? 'Waiting' : exit === '0' ? 'Succeeded' : `Exit ${exit}`)
      const failed = !running && (/^(Failed|Interrupted|Exit |Signal )/.test(outcome))
      rows.push({ id, ...tags, script, python, recorded, cadence, time, paused, loaded: !!text, failed, lastResult:outcome,
        result: paused ? 'Paused' : !text ? 'Not loaded' : running ? 'Running' : outcome })
    }
  }
  return rows.sort((a,b) => a.script.localeCompare(b.script))
}
export async function save(input) {
  let {id, script, python, cadence, time} = input
  let existing
  if (id !== undefined) {
    if (!validId.test(id)) throw Error('Invalid schedule ID.')
    existing = (await list()).find(row => row.id === id)
    if (!existing) throw Error('Schedule no longer exists.')
    if (existing.result === 'Running') throw Error('Wait until this run finishes before editing.')
  } else id = randomUUID()
  const interval = calendar(cadence, time)
  const cron = cadence === 'custom' ? parseCron(time).expression : ''
  const tags = {...scopeTags(input,existing),...(cron ? {cron} : {})}
  for (const path of [script, python]) {
    if (!isAbsolute(path) || /[\x00-\x1f]/.test(path) || !(await stat(path)).isFile()) throw Error('Choose absolute paths to existing files.')
  }
  await access(script, constants.R_OK)
  await access(python, constants.X_OK)
  await mkdir(historyDir(id), { recursive: true, mode: 0o700 })
  await mkdir(agents, { recursive: true, mode: 0o700 })
  const data = { Label: prefix + id, ProgramArguments: ['/bin/sh','-c',recorder,'scheduled-scripts',historyDir(id),python,script],
    Comment:'scheduled-scripts:'+JSON.stringify(tags),
    StartCalendarInterval: interval, StandardOutPath: logPath(id), StandardErrorPath: logPath(id) }
  const path = plist(id, existing?.paused)
  const previous = existing && await readFile(path)
  const temp = `${path}.${randomUUID()}.tmp`
  await writeFile(temp, `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0">${xml(data)}</plist>`, { flag:'wx', mode:0o600 })
  let stopped = false
  let replaced = false
  try {
    if (existing?.loaded) { await ctl('bootout', `${domain()}/${prefix}${id}`); stopped = true }
    await rename(temp,path)
    replaced = true
    if (!existing?.paused) await ctl('bootstrap',domain(),path)
  } catch (e) {
    if (replaced && previous) { await writeFile(temp,previous,{mode:0o600}); await rename(temp,path) }
    if (replaced && !previous) await unlink(path)
    if (stopped) await ctl('bootstrap',domain(),path)
    throw e
  } finally { await rm(temp,{force:true}) }
  return id
}
async function change({id, action}) {
  if (!validId.test(id)) throw Error('Invalid schedule ID.')
  const job = (await list()).find(row => row.id === id)
  if (!job) throw Error('Schedule no longer exists.')
  const target = `${domain()}/${prefix}${id}`
  if (action === 'run' && job.loaded) return ctl('kickstart', target)
  if (action === 'resume' && !job.loaded) {
    if (job.paused) await rename(plist(id,true), plist(id,false))
    try { return await ctl('bootstrap', domain(), plist(id,false)) }
    catch (e) { if (job.paused) await rename(plist(id,false), plist(id,true)); throw e }
  }
  if (action === 'pause' || action === 'remove') {
    if (job.loaded) await ctl('bootout', target)
    if (action === 'remove') {
      await unlink(plist(id,job.paused))
      try { await unlink(logPath(id)) } catch (e) { if (e.code !== 'ENOENT') throw e }
      await rm(historyDir(id),{recursive:true,force:true})
    } else if (!job.paused) await rename(plist(id,false), plist(id,true))
    return
  }
  throw Error('Refresh the list and try again.')
}
async function logs({id,key}) {
  if (!validId.test(id)) throw Error('Invalid schedule ID.')
  if (key !== undefined && !validRun.test(key)) throw Error('Invalid run ID.')
  let file
  try {
    file = await open(key ? join(historyDir(id),key,'output') : logPath(id))
    const {size} = await file.stat()
    const buffer = Buffer.alloc(Math.min(size, 8192))
    const {bytesRead} = await file.read(buffer, 0, buffer.length, size-buffer.length)
    return buffer.toString('utf8',0,bytesRead) || 'No output yet.'
  } catch (e) { if (e.code === 'ENOENT') return 'No output yet.'; throw e }
  finally { await file?.close() }
}
export default function activate(orca) {
  orca.panels.handle('scope',() => scopeContext(orca.host))
  let pending = Promise.resolve()
  for (const [name, fn] of Object.entries({list, create:save, change, logs, history})) {
    orca.panels.handle(name, input => {
      const result = pending.then(() => fn(input))
      pending = result.catch(() => {})
      return result.then(value => name === 'change' || name === 'create' ? null : value)
    })
  }
  orca.panels.handle('pick', async () => {
    try {
      const {stdout} = await exec('/usr/bin/osascript', ['-e', 'POSIX path of (choose file with prompt "Choose a Python script")'])
      return stdout.trimEnd()
    } catch (e) { if (e.stderr?.includes('(-128)')) return ''; throw e }
  })
  orca.panels.handle('pickMany', async () => {
    const picker = `const app = Application.currentApplication();
      app.includeStandardAdditions = true;
      const files = app.chooseFile({withPrompt:"Choose Python scripts to schedule",multipleSelectionsAllowed:true});
      JSON.stringify(files.map(file => file.toString()));`
    try {
      const {stdout} = await exec('/usr/bin/osascript',['-l','JavaScript','-e',picker])
      return JSON.parse(stdout)
    } catch (e) { if (/User canceled|\(-128\)/i.test(e.stderr)) return []; throw e }
  })
}
