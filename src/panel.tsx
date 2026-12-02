import {atom, Badge, Button, Card, Code, EmptyState, Heading, Input, plugin, read, Row, Select, set, Stack, Text} from 'orca'
import type {Job, Run} from './protocol'

const jobs = atom<Job[]>([])
const script = atom('')
const python = atom('/usr/bin/python3')
const cadence = atom('daily')
const time = atom('09:00')
const error = atom('')
const busy = atom(false)
const adding = atom(false)
const editing = atom('')
const failedOnly = atom(false)
const history = atom<{id:string; runs:Run[]}>({id:'', runs:[]})
const confirmId = atom('')
const log = atom({id:'', text:''})
const options = [{value:'daily',label:'Every day'}, {value:'weekdays',label:'Weekdays'}, {value:'hourly',label:'Every hour'}]

async function showHistory(id:string) {
  set(history,{id,runs:await plugin.request('history',{id})})
}
async function refresh() {
  const rows = await plugin.request('list')
  set(jobs, rows)
  const id = read(history).id
  if (id && rows.some(row => row.id === id)) await showHistory(id)
}
function openForm(job?: Job) {
  set(editing,job?.id ?? '')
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
export function setup() { void perform(refresh) }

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
  return next.toLocaleString(undefined,{weekday:'short',hour:'numeric',minute:'2-digit'})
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
  const visible = read(failedOnly) ? rows.filter(job => job.failed) : rows
  const locked = read(busy)
  return <Stack gap="md">
    <Row justify="between"><Heading>Scheduled Scripts</Heading><Badge>{rows.length}</Badge></Row>
    <Row><Button onPress={() => read(adding) ? set(adding,false) : openForm()}>{read(adding) ? 'Close form' : 'New schedule'}</Button>
      <Button disabled={locked} onPress={() => perform(refresh)}>Refresh</Button></Row>
    {read(error) && <Card title="Action failed"><Text>{read(error)}</Text></Card>}
    {read(adding) && <Card title={read(editing) ? 'Edit schedule' : 'New schedule'}><Stack>
      <Input label="Python script" placeholder="Absolute path to .py file" value={read(script)} onChange={v => set(script,v)}/>
      <Button onPress={() => perform(async () => { const path = await plugin.request('pick'); if (path) set(script,path) })}>Browse files</Button>
      <Input label="Python interpreter" value={read(python)} onChange={v => set(python,v)}/>
      <Select label="Repeat" value={read(cadence)} options={options} onChange={v => set(cadence,v)}/>
      <Input label={read(cadence) === 'hourly' ? 'Time (HH:MM; minute used each hour)' : 'Local time (HH:MM)'} value={read(time)} onChange={v => set(time,v)}/>
      <Button disabled={locked || !read(script)} onPress={() => perform(async () => {
        await plugin.request('create',{...(read(editing) ? {id:read(editing)} : {}),script:read(script),python:read(python),cadence:read(cadence),time:read(time)})
        set(script,''); set(adding,false); await refresh()
      })}>Save schedule</Button>
    </Stack></Card>}
    {!rows.length && !locked && !read(error) && <EmptyState title="No scripts scheduled" description="Add a Python file to run on your Mac, even when Orca is closed."/>}
    {!!rows.length && <Select label="Show schedules" value={read(failedOnly) ? 'failed' : 'all'} options={[{value:'all',label:'All schedules'},{value:'failed',label:`Failed (${rows.filter(job => job.failed).length})`}]} onChange={v => set(failedOnly,v==='failed')}/>}
    {!!rows.length && !visible.length && <EmptyState title="No failed schedules" description="No schedule has a failed or interrupted latest run."/>}
    {visible.map(job => <Card key={job.id} title={job.script.split('/').pop()} description={job.script}>
      <Stack><Row><Badge>{job.result}</Badge><Text>{job.cadence === 'hourly' ? `Hourly at :${job.time.slice(-2)}` : `${job.cadence} at ${job.time}`}</Text></Row>
      {job.loaded && <Text>Next: {nextRun(job)}</Text>}
      <Row><Button disabled={locked || !job.loaded} onPress={() => change(job.id,'run')}>Run now</Button>
        <Button disabled={locked} onPress={() => change(job.id,job.loaded ? 'pause' : 'resume')}>{job.loaded ? 'Pause' : 'Resume'}</Button></Row>
      <Row><Button disabled={locked || job.result==='Running'} onPress={() => openForm(job)}>Edit</Button>
        <Button disabled={locked} onPress={() => perform(async () => {set(log,{id:'',text:''}); if(read(history).id===job.id) set(history,{id:'',runs:[]}); else await showHistory(job.id)})}>{read(history).id === job.id ? 'Close history' : 'Run history'}</Button></Row>
      <Row><Button onPress={() => perform(async () => set(log,{id:job.id,text:await plugin.request('logs',{id:job.id})}))}>Launcher / legacy log</Button>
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
      </Stack></Card>)}
  </Stack>
}
