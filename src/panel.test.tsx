import {assert, mockHost, mount, test} from 'orca/testing'
import * as panel from './panel'
const emptyContext = () => ({workspaceId:'',projectId:'',botId:'',projects:[],bots:[]})

test('identifies active work separately from completed run outcomes', async () => {
  const job = {id:'live',script:'/example/live.py',python:'/usr/bin/python3',cadence:'hourly',
    time:'00:15',recorded:true,paused:false,loaded:true,failed:false,result:'Running'}
  const view = await mount(panel,{host:mockHost({requests:{
    scope:emptyContext,list:()=>[job],history:()=>[
      {key:'current',started:1700000090,duration:null,code:null,status:'Running'},
      {key:'previous',started:1700000000,duration:1,code:0,status:'Succeeded'}
    ]
  }})})
  try {
    await view.press({type:'ListItem'})
    assert.ok(view.find({text:'Running'}))
    assert.equal(view.find({text:'🟢 Running'}),null)
    await view.press({text:'Run history'})
    assert.ok(view.find({text:'✅ Succeeded'}))
    assert.equal(view.find({text:'Remove'}),null)
  } finally { await view.unmount() }
})

test('edits the existing failed schedule and preserves its identifier', async () => {
  const job = {id:'example', script:'/example/report.py', python:'/example/bin/python',
    cadence:'daily', time:'09:00', paused:false, loaded:true, failed:true, recorded:true, result:'Failed'}
  let saved: unknown
  const host = mockHost({requests:{
    scope:emptyContext,
    list: () => [job],
    create: input => { saved = input; return null },
    history: () => [{key:'example-run', started:1700000000, duration:2, code:7, status:'Failed'}],
    logs: () => 'sample output'
  }})
  const view = await mount(panel,{host})
  assert.equal(view.find({label:'Project scope'}),null)
  assert.equal(view.find({text:'/example/report.py'}),null)
  await view.press({text:'Filters'})
  await view.select({label:'Show schedules'},'failed')
  await view.press({type:'ListItem'})
  await view.press({text:'Run history'})
  assert.ok(view.find({text:'🔴 Failed'}))
  await view.press({text:'View output'})
  await view.press({text:'Edit'})
  await view.press({text:'Save schedule'})
  assert.deepEqual(saved,{id:job.id,projectId:'',botId:'',script:job.script,python:job.python,cadence:job.cadence,time:job.time})
  assert.deepEqual(view.errors,[])
  await view.unmount()
})

test('reviews fifteen files before enabling and retries only the failed file', async () => {
  const paths = Array.from({length:15},(_,i) => `/example/report-${i}.py`)
  const saved:string[] = []
  let rejectLast = true
  const host = mockHost({requests:{
    scope:emptyContext,
    list: () => [],
    pickMany: () => paths,
    create: ({script,python}) => {
      assert.equal(python,'/example/bin/python')
      if (rejectLast && script === paths[14]) throw Error('Interpreter unavailable')
      saved.push(script)
      return null
    }
  }})
  const view = await mount(panel,{host})
  await view.press({text:'Bulk add'})
  assert.deepEqual(saved,[])
  await view.press({text:'Interpreter and tags'})
  await view.type({label:'Python interpreter'},'/example/bin/python',{replace:true})
  await view.press({text:'Enable 15 schedules'})
  assert.deepEqual(saved,paths.slice(0,14))
  rejectLast = false
  await view.press({text:'Enable 1 schedule'})
  assert.deepEqual(saved,paths)
  await view.unmount()
})

test('duplicates settings without reusing the original job ID', async () => {
  const original = {id:'original', script:'/example/task.py', python:'/example/venv/bin/python',
    cadence:'hourly', time:'00:35', paused:true, loaded:false, failed:false, recorded:true, result:'Paused'}
  let copy:unknown
  const view = await mount(panel,{host:mockHost({requests:{
    scope:emptyContext,
    list: () => [original], create: input => {copy=input; return null}
  }})})
  await view.press({text:'Filters'})
  await view.type({label:'Find a script'},'TASK')
  await view.select({label:'Show schedules'},'paused')
  await view.press({type:'ListItem'})
  await view.press({text:'More'})
  await view.press({text:'Duplicate'})
  assert.equal(copy,undefined)
  await view.press({text:'Save schedule'})
  assert.deepEqual(copy,{script:original.script,python:original.python,cadence:'hourly',time:'00:35'})
  await view.unmount()
})

test('saves a custom cron expression and rejects a broken one', async () => {
  let saved:unknown
  const view = await mount(panel,{host:mockHost({requests:{
    scope:emptyContext,
    list:() => [],
    create: input => { saved = input; return null }
  }})})
  try {
    await view.press({text:'New schedule'})
    await view.type({label:'Python script'},'/example/cron.py')
    await view.select({label:'Repeat'},'custom')
    await view.type({label:'Cron expression'},'61 * * * *',{replace:true})
    assert.equal(view.find({text:'Save schedule'})?.disabled,true)
    assert.ok(view.find({text:/between 0 and 59/}))
    await view.type({label:'Cron expression'},'*/15 * * * *',{replace:true})
    assert.ok(view.find({text:/Every 15 minutes/}))
    await view.type({label:'Cron expression'},'0 9 * * 1-5',{replace:true})
    assert.ok(view.find({text:/Every weekday at 09:00/}))
    await view.press({text:'Save schedule'})
    assert.deepEqual(saved,{script:'/example/cron.py',python:'/usr/bin/python3',cadence:'custom',time:'0 9 * * 1-5'})
    assert.deepEqual(view.errors,[])
  } finally { await view.unmount() }
})

test('edits a custom schedule without losing its expression', async () => {
  const job = {id:'cron-one',script:'/example/nightly.py',python:'/usr/bin/python3',
    cadence:'custom',time:'0 3 * * 2',recorded:true,paused:true,loaded:false,failed:false,result:'Paused'}
  let saved:unknown
  const view = await mount(panel,{host:mockHost({requests:{
    scope:emptyContext,
    list:() => [job],
    create: input => { saved = input; return null }
  }})})
  try {
    await view.press({type:'ListItem'})
    assert.ok(view.find({text:'Every Tue at 03:00'}))
    await view.press({text:'Edit'})
    await view.press({text:'Save schedule'})
    assert.deepEqual(saved,{id:job.id,projectId:'',botId:'',script:job.script,python:job.python,cadence:'custom',time:'0 3 * * 2'})
  } finally { await view.unmount() }
})

test('starts in the bot/project intersection, inherits tags, and shows legacy jobs on demand', async () => {
  const base = {script:'/examples/bot.py',id:'one',projectId:'project-a',botId:'bot-a',
    python:'/usr/bin/python3',cadence:'daily',time:'08:00',recorded:true,paused:false,loaded:true,failed:false,result:'Waiting'}
  let saved:unknown
  const host = mockHost({requests:{
    scope:() => ({workspaceId:'workspace',projectId:'project-a',botId:'bot-a',
      projects:[{id:'project-a',name:'Example project'}],bots:[{id:'bot-a',name:'Example bot'}]}),
    list:() => [base,{...base,id:'two',botId:'bot-b'},{...base,id:'three',projectId:'project-b'},
      {...base,id:'legacy',projectId:'',botId:''}],
    create: data => {saved=data;return null}
  }})
  const view = await mount(panel,{host})
  try {
  assert.equal(view.findAll({type:'ListItem'}).length,1)
  await view.press({text:'New schedule'})
  assert.equal(view.find({text:'bot.py'}),null)
  await view.type({label:'Python script'},'/examples/new.py')
  await view.press({text:'Save schedule'})
  assert.deepEqual(saved,{projectId:'project-a',botId:'bot-a',script:'/examples/new.py',python:'/usr/bin/python3',cadence:'daily',time:'09:00'})
  await view.press({text:'Filters'})
  await view.select({label:'Bot scope'},'__unscoped__')
  assert.equal(view.findAll({type:'ListItem'}).length,2)
  await view.press({text:'All schedules'})
  assert.equal(view.findAll({type:'ListItem'}).length,4)
  await view.press({text:'Current project & bot'})
  assert.equal(view.findAll({type:'ListItem'}).length,1)
  await view.press({type:'ListItem'})
  assert.equal(view.findAll({type:'ListItem'}).length,0)
  await view.press({text:'← Back to schedules'})
  assert.equal(view.findAll({type:'ListItem'}).length,1)
  } finally { await view.unmount() }
})
