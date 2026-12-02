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
  await view.press({text:'Run history'})
  await view.press({text:'View output'})
  await view.press({text:'Edit'})
  await view.press({text:'Save schedule'})
  assert.deepEqual(saved,{id:job.id,script:job.script,python:job.python,cadence:job.cadence,time:job.time})
  assert.deepEqual(view.errors,[])
  await view.unmount()
})
