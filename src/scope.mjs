import {readFile, readdir} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join, sep} from 'node:path'

// Orca's local bot homes are explicit associations. Never infer ownership from
// a terminal title or from two projects or bots having similar display names.
async function localBots() {
  const root = join(homedir(),'.orca','bots')
  let entries
  try { entries = await readdir(root,{withFileTypes:true}) }
  catch (e) { if (e.code === 'ENOENT') return []; throw e }
  const bots = []
  for (const entry of entries.filter(item => item.isDirectory())) {
    const path = join(root,entry.name)
    try {
      const {id,name} = JSON.parse(await readFile(join(path,'bot.json'),'utf8'))
      if (typeof id === 'string' && typeof name === 'string') bots.push({id,name,path})
    } catch (e) { if (e.code !== 'ENOENT' && !(e instanceof SyntaxError)) throw e }
  }
  return bots
}

export async function scopeContext(host) {
  const [context, inventory, bots] = await Promise.all([
    host.call('workspace.readContext'), host.call('workspace.list'), localBots()
  ])
  const projects = new Map()
  const projectId = row => row.projectId || row.id
  for (const row of inventory.workspaces) projects.set(projectId(row),row.project || row.name)
  const current = inventory.workspaces.find(row => row.id === context?.workspaceId)
  const bot = current && (!current.hostId || current.hostId === 'local')
    ? bots.find(b => current.path === b.path || current.path.startsWith(b.path+sep)) : null
  return {
    workspaceId:context?.workspaceId || '', projectId:current ? projectId(current) : '',
    botId:bot?.id || '', projects:Array.from(projects,([id,name]) => ({id,name})),
    bots:bots.map(({id,name}) => ({id,name}))
  }
}

export function scopeTags(input, existing = {}) {
  const tags = {}
  for (const key of ['projectId','botId']) {
    const value = input[key] === undefined ? existing?.[key] : input[key]
    if (value === undefined || value === '') continue
    if (typeof value !== 'string' || value.length > 4096 || /[\x00-\x1f]/.test(value)) throw Error(`Invalid ${key}.`)
    tags[key] = value
  }
  return tags
}
