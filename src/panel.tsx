import {atom, Badge, Button, Card, Code, EmptyState, Heading, Input, plugin, read, Row, Select, set, Stack, Text} from 'orca'
import type {Job} from './protocol'

const jobs = atom<Job[]>([])
const script = atom('')
const python = atom('/usr/bin/python3')
const cadence = atom('daily')
const time = atom('09:00')
const error = atom('')
const busy = atom(false)
const adding = atom(false)
const confirmId = atom('')
const log = atom({id:'', text:''})
const options = [{value:'daily',label:'Every day'}, {value:'weekdays',label:'Weekdays'}, {value:'hourly',label:'Every hour'}]

async function refresh() { set(jobs, await plugin.request('list')) }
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
  const locked = read(busy)
  return <Stack gap="md">
    <Row justify="between"><Heading>Scheduled Scripts</Heading><Badge>{rows.length}</Badge></Row>
    <Row><Button onPress={() => set(adding,!read(adding))}>{read(adding) ? 'Close form' : 'New schedule'}</Button>
      <Button disabled={locked} onPress={() => perform(refresh)}>Refresh</Button></Row>
    {read(error) && <Card title="Action failed"><Text>{read(error)}</Text></Card>}
    {read(adding) && <Card title="New schedule"><Stack>
      <Input label="Python script" placeholder="Absolute path to .py file" value={read(script)} onChange={v => set(script,v)}/>
      <Button onPress={() => perform(async () => { const path = await plugin.request('pick'); if (path) set(script,path) })}>Browse files</Button>
      <Input label="Python interpreter" value={read(python)} onChange={v => set(python,v)}/>
      <Select label="Repeat" value={read(cadence)} options={options} onChange={v => set(cadence,v)}/>
      <Input label={read(cadence) === 'hourly' ? 'Time (HH:MM; minute used each hour)' : 'Local time (HH:MM)'} value={read(time)} onChange={v => set(time,v)}/>
      <Button disabled={locked || !read(script)} onPress={() => perform(async () => {
        await plugin.request('create',{script:read(script),python:read(python),cadence:read(cadence),time:read(time)})
        set(script,''); set(adding,false); await refresh()
      })}>Save schedule</Button>
    </Stack></Card>}
    {!rows.length && !locked && !read(error) && <EmptyState title="No scripts scheduled" description="Add a Python file to run on your Mac, even when Orca is closed."/>}
    {rows.map(job => <Card key={job.id} title={job.script.split('/').pop()} description={job.script}>
      <Stack><Row><Badge>{job.result}</Badge><Text>{job.cadence === 'hourly' ? `Hourly at :${job.time.slice(-2)}` : `${job.cadence} at ${job.time}`}</Text></Row>
      {job.loaded && <Text>Next: {nextRun(job)}</Text>}
      <Row><Button disabled={locked || !job.loaded} onPress={() => change(job.id,'run')}>Run now</Button>
        <Button disabled={locked} onPress={() => change(job.id,job.loaded ? 'pause' : 'resume')}>{job.loaded ? 'Pause' : 'Resume'}</Button></Row>
      <Row><Button onPress={() => perform(async () => set(log,{id:job.id,text:await plugin.request('logs',{id:job.id})}))}>View logs</Button>
        <Button onPress={() => set(confirmId,job.id)}>Remove</Button></Row>
      {read(log).id === job.id && <Stack><Code block>{read(log).text}</Code><Button onPress={() => set(log,{id:'',text:''})}>Close logs</Button></Stack>}
      {read(confirmId) === job.id && <Stack><Text>Stop this job and delete its schedule and log?</Text><Row>
        <Button disabled={locked} onPress={() => change(job.id,'remove')}>Delete schedule</Button><Button onPress={() => set(confirmId,'')}>Cancel</Button>
      </Row></Stack>}
      </Stack></Card>)}
  </Stack>
}
