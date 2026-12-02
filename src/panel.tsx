import {atom, Badge, Button, Card, Code, EmptyState, Heading, IconButton, Input, List, ListItem, plugin, read, Row, Select, set, Stack, Text} from 'orca'
import type {Choice, Context, Job, Run} from './protocol'
import type {PanelContext} from 'orca'

const jobs = atom<Job[]>([])
const context = atom<Context|null>(null)
const project = atom('')
const bot = atom('')
const draftProject = atom('')
const draftBot = atom('')
const noTag = '__unscoped__'
const preferences = atom<Record<string,{project:string;bot:string}>>('scope-preferences',{}, {persist:'plugin'})
function scopeKey(ctx:Context) { return JSON.stringify([ctx.workspaceId,ctx.projectId]) }
function currentScope(ctx:Context|null) {
  const pref = ctx && read(preferences)[scopeKey(ctx)]
  const projectId = ctx?.projectId || pref?.project || ''
  const botId = ctx?.botId || (pref?.project===projectId ? pref.bot : '')
  return {projectId,botId}
}
function selectScope(projectId:string,botId:string,remember=true) {
  set(project,projectId); set(bot,botId)
  set(selected,''); set(confirmId,''); set(history,{id:'',runs:[]}); set(log,{id:'',text:''})
  const ctx = read(context)
  if (ctx && remember) set(preferences,{...read(preferences),[scopeKey(ctx)]:{project:projectId,bot:botId}})
}
function choices(items:Choice[],other:(string|undefined)[],empty:string) {
  const map = new Map(items.map(item => [item.id,item.name]))
  for (const id of other) if (id && !map.has(id)) map.set(id,id)
  return [{value:noTag,label:empty},...Array.from(map,([value,label]) => ({value,label})).sort((a,b) => a.label.localeCompare(b.label))]
}
function draftTags() {
  // On edit an empty value explicitly removes the old tag.
  return {...(read(editing) || read(draftProject) ? {projectId:read(draftProject)} : {}),
    ...(read(editing) || read(draftBot) ? {botId:read(draftBot)} : {})}
}
const script = atom('')
const python = atom('/usr/bin/python3')
const cadence = atom('daily')
const time = atom('09:00')
const error = atom('')
const busy = atom(false)
const adding = atom(false)
const editing = atom('')
const filter = atom('all')
const filtersOpen = atom(false)
const search = atom('')
const sort = atom('next')
const selected = atom('')
const drafts = atom<{script:string; interpreter:string}[]>([])
const notice = atom('')
const history = atom<{id:string; runs:Run[]}>({id:'', runs:[]})
const confirmId = atom('')
const log = atom({id:'', text:''})
const options = [{value:'daily',label:'Every day'}, {value:'weekdays',label:'Weekdays'}, {value:'hourly',label:'Every hour'}]

async function showHistory(id:string) {
  set(history,{id,runs:await plugin.request('history',{id})})
}
async function refresh() {
  const [ctx,rows] = await Promise.all([plugin.request('scope'),plugin.request('list')])
  const previous = read(context)
  set(context,ctx)
  if (!previous || scopeKey(previous)!==scopeKey(ctx) || previous.botId!==ctx.botId) {
    const {projectId,botId} = currentScope(ctx)
    selectScope(projectId,botId,false)
  }
  set(jobs, rows)
  const id = read(history).id
  if (id && rows.some(row => row.id === id)) await showHistory(id)
}
function openForm(job?: Job, duplicate = false) {
  set(draftProject,job ? job.projectId || '' : read(project))
  set(draftBot,job ? job.botId || '' : read(bot))
  set(editing,duplicate ? '' : job?.id ?? '')
  set(drafts,[])
  set(notice,'')
  set(script,job?.script ?? '')
  set(python,job?.python ?? '/usr/bin/python3')
  set(time,job?.time ?? '09:00')
  set(cadence,job?.cadence ?? 'daily')
  set(adding,true)
}
async function perform(fn: () => Promise<void>) {
  if (read(busy)) return
  set(busy,true)
  set(error,'')
  try { await fn() }
  catch (e) { set(error,e instanceof Error ? e.message : String(e)) }
  finally { set(busy,false) }
}
export function setup(ctx: PanelContext) {
  void perform(refresh)
  const timer = setInterval(() => {
    if (read(ctx.visible) && !read(busy) && !read(adding) && !read(error)) void perform(refresh)
  },30000)
  return () => clearInterval(timer)
}

function nextRun(job: Job) {
  const now = new Date()
  const next = new Date(now)
  const [h,m] = job.time.split(':').map(Number)
  next.setHours(job.cadence === 'hourly' ? now.getHours() : h,m,0,0)
  if (next <= now) {
    if (job.cadence === 'hourly') next.setHours(next.getHours()+1)
    else next.setDate(next.getDate()+1)
  }
  while (job.cadence === 'weekdays' && [0,6].includes(next.getDay())) next.setDate(next.getDate()+1)
  return next
}
async function pickBatch() {
  const paths = await plugin.request('pickMany')
  if (!paths.length) return
  openForm()
  set(drafts,[...new Set(paths)].map(path => ({script:path,interpreter:''})))
}
async function saveBatch() {
  const batch = read(drafts)
  const shared = {...draftTags(),cadence:read(cadence), time:read(time), python:read(python)}
  const failures:string[] = []
  for (const draft of batch) {
    try {
      await plugin.request('create',{...shared,script:draft.script,python:draft.interpreter || shared.python})
      set(drafts,read(drafts).filter(item => item.script !== draft.script))
    } catch (e) { failures.push(`${draft.script}: ${e instanceof Error ? e.message : String(e)}`) }
  }
  set(notice,`Enabled ${batch.length-failures.length} of ${batch.length} schedules.`)
  if (!failures.length) { set(adding,false); set(filter,'all'); set(search,''); set(sort,'next') }
  await refresh()
  if (failures.length) throw Error(failures.join('\n'))
}
function change(id:string, action:string) {
  return perform(async () => {
    await plugin.request('change',{id,action})
    set(confirmId,'')
    await refresh()
  })
}
export default function Panel() {
  const rows = read(jobs)
  const ctx = read(context)
  const scoped = rows.filter(job => (!read(project) || job.projectId===read(project)) && (!read(bot) || job.botId===read(bot)))
  const projects = choices(ctx?.projects || [],[...rows.map(j=>j.projectId),read(project),read(draftProject)],'All projects')
  const bots = choices(ctx?.bots || [],[...rows.map(j=>j.botId),read(bot),read(draftBot)],'All bots')
  const query = read(search).trim().toLowerCase()
  const visible = scoped.filter(job => job.script.toLowerCase().includes(query) &&
    (read(filter)==='all' || (read(filter)==='failed' && job.failed) ||
    (read(filter)==='paused' && job.paused) || (read(filter)==='running' && job.result==='Running')))
  const next = new Map(visible.filter(job => job.loaded).map(job => [job.id,nextRun(job)]))
  const filename = (job:Job) => job.script.split('/').pop() || job.script
  visible.sort((a,b) => (read(sort)==='next' ?
    (next.get(a.id)?.getTime() ?? Infinity) - (next.get(b.id)?.getTime() ?? Infinity) : 0)
    || filename(a).localeCompare(filename(b)) || a.script.localeCompare(b.script))
  const locked = read(busy)
  const batch = read(drafts)
  const labelFor = (items:{value:string;label:string}[], id?:string) => items.find(item=>item.value===id)?.label
  const scopeLabel = [labelFor(projects,read(project)),labelFor(bots,read(bot))].filter(Boolean).join(' · ') || 'All schedules'
  const current = currentScope(ctx)
  const hasTarget = Boolean(current.projectId || current.botId)
  const isCurrent = hasTarget && read(project)===current.projectId && read(bot)===current.botId
  const isAll = !read(project) && !read(bot)
  const detail = visible.find(job=>job.id===read(selected))
  function switchView(target:boolean) {
    const destination = currentScope(read(context))
    if (target && !destination.projectId && !destination.botId) {
      set(filtersOpen,true)
      set(notice,'Choose a project or bot below to set your current view.')
      return
    }
    selectScope(target ? destination.projectId : '',target ? destination.botId : '',false)
    set(notice,'')
    set(filtersOpen,false)
    set(search,'')
    set(filter,'all')
  }
  function cadenceLabel(job:Job) {
    return job.cadence==='hourly' ? `Hourly at :${job.time.slice(-2)}` : `${job.cadence==='weekdays' ? 'Weekdays' : 'Daily'} at ${job.time}`
  }
  function nextLabel(job:Job) {
    return next.get(job.id)?.toLocaleString(undefined,{weekday:'short',hour:'numeric',minute:'2-digit'})
  }
  return <Stack gap="md">
    <Row justify="between"><Heading>Scheduled Scripts</Heading>
      {read(adding) ? <Button variant="ghost" disabled={locked} onPress={()=>set(adding,false)}>Cancel</Button> :
        <IconButton label="Refresh schedules" icon="refresh" variant="ghost" disabled={locked} onPress={() => perform(refresh)}/>}</Row>
    {!read(adding) && !detail && <Stack gap="sm">
      <Row gap="xs" wrap>
        <Button size="sm" variant={isCurrent ? 'solid':'outline'} icon="filter" disabled={locked} onPress={()=>perform(async()=>{await refresh();switchView(true)})}>Current project &amp; bot</Button>
        <Button size="sm" variant={isAll ? 'solid':'outline'} disabled={locked} onPress={()=>switchView(false)}>All schedules</Button>
      </Row>
      <Row gap="xs" wrap><Button icon="add" variant="solid" tone="accent" disabled={locked} onPress={()=>openForm()}>New schedule</Button>
        <Button variant="ghost" disabled={locked} onPress={() => perform(pickBatch)}>Bulk add</Button>
        <Button icon="filter" variant="ghost" onPress={()=>set(filtersOpen,!read(filtersOpen))}>{read(filtersOpen) ? 'Hide filters' : 'Filters'}</Button></Row>
      <Row gap="xs" wrap><Text muted size="sm">{isAll ? `${visible.length} scheduled` : `${scopeLabel} · ${visible.length} scheduled`}</Text>
        {read(filter)!=='all' && <Text muted>{read(filter)}</Text>}
        {query && <Text muted>“{read(search)}”</Text>}</Row>
      {read(filtersOpen) && <Card><Stack gap="sm">
        <Input type="search" label="Find a script" labelHidden placeholder="Search name or path" value={read(search)} onChange={v=>set(search,v)}/>
        <Select label="Project scope" value={read(project) || noTag} options={projects} onChange={id=>selectScope(id===noTag ? '' : id,'')}/>
        <Select label="Bot scope" value={read(bot) || noTag} options={bots} onChange={id=>selectScope(read(project),id===noTag ? '' : id)}/>
        <Select label="Show schedules" value={read(filter)} options={[{value:'all',label:'All statuses'},{value:'failed',label:`Failed (${scoped.filter(job => job.failed).length})`},{value:'running',label:'Running'},{value:'paused',label:'Paused'}]} onChange={v=>set(filter,v)}/>
        <Select label="Sort by" value={read(sort)} options={[{value:'next',label:'Next run'},{value:'name',label:'Script name'}]} onChange={v=>set(sort,v)}/>
      </Stack></Card>}
    </Stack>}
    {read(notice) && <Text>{read(notice)}</Text>}
    {read(error) && <Card title="Action failed"><Text>{read(error)}</Text></Card>}
    {read(adding) && <Card title={batch.length ? 'Review batch' : read(editing) ? 'Edit schedule' : 'New schedule'}><Stack>
      {!batch.length && <Stack><Input label="Python script" placeholder="Absolute path to .py file" value={read(script)} onChange={v => set(script,v)}/>
      <Button onPress={() => perform(async () => { const path = await plugin.request('pick'); if (path) set(script,path) })}>Browse files</Button></Stack>}
      <Input label="Python interpreter" value={read(python)} onChange={v => set(python,v)}/>
      <Select label="Repeat" value={read(cadence)} options={options} onChange={v => set(cadence,v)}/>
      <Input label={read(cadence) === 'hourly' ? 'Time (HH:MM; minute used each hour)' : 'Local time (HH:MM)'} value={read(time)} onChange={v => set(time,v)}/>
      <Select label="Project tag" value={read(draftProject) || noTag} options={[{value:noTag,label:'No project'},...projects.slice(1)]} onChange={id=>set(draftProject,id===noTag ? '' : id)}/>
      <Select label="Bot tag" value={read(draftBot) || noTag} options={[{value:noTag,label:'No bot'},...bots.slice(1)]} onChange={id=>set(draftBot,id===noTag ? '' : id)}/>
      {!!batch.length && <Stack><Text>All files below use the repeat and time above. Leave an override blank to use the shared interpreter.</Text>
        {batch.map(item => <Card key={item.script} title={item.script}>
          <Input label="Interpreter override" disabled={locked} placeholder={read(python)} value={item.interpreter}
            onChange={v => set(drafts,read(drafts).map(d => d.script===item.script ? {...d,interpreter:v} : d))}/>
          <Button disabled={locked} onPress={() => {
            set(drafts,read(drafts).filter(d => d.script!==item.script))
            if (!read(drafts).length) set(adding,false)
          }}>Exclude</Button>
        </Card>)}
        <Button disabled={locked} onPress={() => perform(saveBatch)}>Enable {batch.length} {batch.length===1 ? 'schedule' : 'schedules'}</Button></Stack>}
      {!batch.length && <Button disabled={locked || !read(script)} onPress={() => perform(async () => {
        await plugin.request('create',{...draftTags(),...(read(editing) ? {id:read(editing)} : {}),script:read(script),python:read(python),cadence:read(cadence),time:read(time)})
        set(script,''); set(adding,false); await refresh()
      })}>Save schedule</Button>}
    </Stack></Card>}
    {!read(adding) && !rows.length && !locked && !read(error) && <EmptyState title="No scripts scheduled" description="Add a Python file to run on your Mac, even when Orca is closed."/>}
    {!read(adding) && !!rows.length && !visible.length && <EmptyState title="No matching schedules" description="Change Filters or choose All schedules."/>}
    {!read(adding) && !detail && !!visible.length && <List label="Scheduled scripts">{visible.map(job =>
      <ListItem key={job.id} title={filename(job)} icon={job.failed ? 'warning' : job.paused ? 'pause' : 'calendar'}
        description={[job.result,job.loaded ? `Next ${nextLabel(job)}` : cadenceLabel(job),
          !read(project) && labelFor(projects,job.projectId),!read(bot) && labelFor(bots,job.botId)].filter(Boolean).join(' · ')}
        onPress={()=>{set(selected,job.id);set(confirmId,'');set(log,{id:'',text:''});set(history,{id:'',runs:[]})}}/>
    )}</List>}
    {!read(adding) && detail && renderDetail(detail)}
  </Stack>

  function renderDetail(job:Job) {
    return <Stack gap="sm">
      <Button variant="ghost" onPress={()=>{set(selected,'');set(history,{id:'',runs:[]})}}>Back to schedules</Button>
      <Heading>{filename(job)}</Heading>
      <Row gap="xs" wrap><Badge tone={job.failed ? 'danger':'neutral'}>{job.result}</Badge><Text>{cadenceLabel(job)}</Text></Row>
      {job.loaded && <Text>Next {nextLabel(job)}</Text>}
      <Text muted size="sm">{job.script}</Text>
      {job.lastResult && job.lastResult !== job.result && job.lastResult !== 'Waiting' && <Text>Latest run: {job.lastResult}</Text>}
      <Row><Button disabled={locked || !job.loaded} onPress={() => change(job.id,'run')}>Run now</Button>
        <Button disabled={locked} onPress={() => change(job.id,job.loaded ? 'pause' : 'resume')}>{job.loaded ? 'Pause' : 'Resume'}</Button></Row>
      <Row wrap><Button disabled={locked || job.result==='Running'} onPress={() => openForm(job)}>Edit</Button>
        <Button disabled={locked} onPress={() => openForm(job,true)}>Duplicate</Button>
        <Button disabled={locked} onPress={() => perform(async () => {set(log,{id:'',text:''}); if(read(history).id===job.id) set(history,{id:'',runs:[]}); else await showHistory(job.id)})}>{read(history).id === job.id ? 'Close history' : 'Run history'}</Button></Row>
      <Row wrap><Button onPress={() => perform(async () => set(log,{id:job.id,text:await plugin.request('logs',{id:job.id})}))}>Launcher / legacy log</Button>
        <Button onPress={() => set(confirmId,job.id)}>Remove</Button></Row>
      {read(history).id === job.id && <Stack><Heading>Recent runs</Heading>
        {!job.recorded && <Text>Edit and save this older schedule to record future runs. Its existing output stays in the legacy log.</Text>}
        {!read(history).runs.length && <Text>No recorded runs yet.</Text>}
        {read(history).runs.map(run => <Card key={run.key} title={new Date(run.started*1000).toLocaleString()}>
          <Text>{run.status}{run.code !== null ? ` · Exit ${run.code} · ${run.duration}s` : ''}</Text>
          <Button onPress={() => perform(async () => set(log,{id:job.id,text:`${new Date(run.started*1000).toLocaleString()}\n${await plugin.request('logs',{id:job.id,key:run.key})}`}))}>View output</Button>
        </Card>)}
      </Stack>}
      {read(log).id === job.id && <Stack><Code block>{read(log).text}</Code><Button onPress={() => set(log,{id:'',text:''})}>Close logs</Button></Stack>}
      {read(confirmId) === job.id && <Stack><Text>Stop this job and delete its schedule, history and logs?</Text><Row>
        <Button disabled={locked} onPress={() => change(job.id,'remove')}>Delete schedule</Button><Button onPress={() => set(confirmId,'')}>Cancel</Button>
      </Row></Stack>}
      </Stack>
  }
}
