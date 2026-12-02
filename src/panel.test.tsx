import {assert, mockHost, mount, test} from 'orca/testing'
import * as panel from './panel'

test('edits the existing failed schedule and preserves its identifier', async () => {
  const job = {id:'example', script:'/example/report.py', python:'/example/bin/python',
    cadence:'daily', time:'09:00', paused:false, loaded:true, failed:true, recorded:true, result:'Failed'}
  let saved: unknown
  const host = mockHost({requests:{
    list: () => [job],
    create: input => { saved = input; return null },
    history: () => [{key:'example-run', started:1700000000, duration:2, code:7, status:'Failed'}],
    logs: () => 'sample output'
  }})
  const view = await mount(panel,{host})
  await view.select({label:'Show schedules'},'failed')
  await view.press({text:'Manage'})
  await view.press({text:'Run history'})
  await view.press({text:'View output'})
  await view.press({text:'Edit'})
  await view.press({text:'Save schedule'})
  assert.deepEqual(saved,{id:job.id,script:job.script,python:job.python,cadence:job.cadence,time:job.time})
  assert.deepEqual(view.errors,[])
  await view.unmount()
})

test('reviews fifteen files before enabling and retries only the failed file', async () => {
  const paths = Array.from({length:15},(_,i) => `/example/report-${i}.py`)
  const saved:string[] = []
  let rejectLast = true
  const host = mockHost({requests:{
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
    list: () => [original], create: input => {copy=input; return null}
  }})})
  await view.type({label:'Find a script'},'TASK')
  await view.select({label:'Show schedules'},'paused')
  await view.press({text:'Manage'})
  await view.press({text:'Duplicate'})
  assert.equal(copy,undefined)
  await view.press({text:'Save schedule'})
  assert.deepEqual(copy,{script:original.script,python:original.python,cadence:'hourly',time:'00:35'})
  await view.unmount()
})
