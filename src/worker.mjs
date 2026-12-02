import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { access, mkdir, open, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'

const exec = promisify(execFile)
const agents = join(homedir(), 'Library', 'LaunchAgents')
const privateDir = join(homedir(), 'Library', 'Application Support', 'Orca Scheduled Scripts')
const prefix = 'dev.orca-scheduled-scripts.'
const validId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const domain = () => `gui/${process.getuid()}`
const ctl = (...args) => exec('/bin/launchctl', args)
const plist = (id, paused) => join(paused ? privateDir : agents, `${prefix}${id}.plist`)
const logPath = id => join(privateDir, `${id}.log`)

export function calendar(cadence, time) {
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
async function list() {
  if (process.platform !== 'darwin') throw Error('Scheduled Scripts requires macOS.')
  const rows = []
  for (const paused of [false, true]) {
    for (const name of await names(paused ? privateDir : agents)) {
      const id = name.slice(prefix.length, -6)
      if (!name.startsWith(prefix) || !name.endsWith('.plist') || !validId.test(id)) continue
      const { stdout } = await exec('/usr/bin/plutil', ['-convert', 'json', '-o', '-', plist(id, paused)])
      const job = JSON.parse(stdout)
      const spec = job.StartCalendarInterval
      const clock = Array.isArray(spec) ? spec[0] : spec
      const text = paused ? '' : await status(id)
      const running = /^\s*state = running$/m.test(text)
      const exit = text.match(/^\s*last exit code = (\d+)/m)?.[1]
      const signal = text.match(/^\s*last terminating signal = (.+)/m)?.[1]
      const cadence = Array.isArray(spec) ? 'weekdays' : clock.Hour === undefined ? 'hourly' : 'daily'
      const time = [clock.Hour ?? 0, clock.Minute].map(n => String(n).padStart(2, '0')).join(':')
      rows.push({ id, script: job.ProgramArguments[1], cadence, time, paused, loaded: !!text,
        result: paused ? 'Paused' : !text ? 'Not loaded' : running ? 'Running' : signal ? `Signal ${signal}` : exit === undefined ? 'Waiting' : exit === '0' ? 'Succeeded' : `Exit ${exit}` })
    }
  }
  return rows.sort((a,b) => a.script.localeCompare(b.script))
}
async function create({ script, python, cadence, time }) {
  const interval = calendar(cadence, time)
  for (const path of [script, python]) {
    if (!isAbsolute(path) || /[\x00-\x1f]/.test(path) || !(await stat(path)).isFile()) throw Error('Choose absolute paths to existing files.')
  }
  await access(script, constants.R_OK)
  await access(python, constants.X_OK)
  const id = randomUUID()
  await mkdir(privateDir, { recursive: true, mode: 0o700 })
  await mkdir(agents, { recursive: true, mode: 0o700 })
  const data = { Label: prefix + id, ProgramArguments: [python, script], WorkingDirectory: dirname(script),
    StartCalendarInterval: interval, StandardOutPath: logPath(id), StandardErrorPath: logPath(id) }
  const path = plist(id, false)
  await writeFile(plist(id, true), `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0">${xml(data)}</plist>`, { flag: 'wx', mode: 0o600 })
  await rename(plist(id, true), path)
  try { await ctl('bootstrap', domain(), path) } catch (e) { await rename(path, plist(id,true)); throw e }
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
    } else if (!job.paused) await rename(plist(id,false), plist(id,true))
    return
  }
  throw Error('Refresh the list and try again.')
}
async function logs({id}) {
  if (!validId.test(id)) throw Error('Invalid schedule ID.')
  let file
  try {
    file = await open(logPath(id))
    const {size} = await file.stat()
    const buffer = Buffer.alloc(Math.min(size, 8192))
    const {bytesRead} = await file.read(buffer, 0, buffer.length, size-buffer.length)
    return buffer.toString('utf8',0,bytesRead) || 'No output yet.'
  } catch (e) { if (e.code === 'ENOENT') return 'No output yet.'; throw e }
  finally { await file?.close() }
}
export default function activate(orca) {
  let pending = Promise.resolve()
  for (const [name, fn] of Object.entries({list, create, change, logs})) {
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
}
