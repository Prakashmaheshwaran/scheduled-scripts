import {defineCheck} from 'orca/testing'
import type {Job} from './protocol'

const example:Job = {
  id:'daily-report', script:'/examples/daily_report.py', python:'/usr/bin/python3',
  cadence:'daily', time:'09:00', recorded:true, loaded:true, paused:false, failed:false,
  result:'Succeeded', lastResult:'Succeeded'
}
export default defineCheck({
  overview:{requests:{scope:() => ({workspaceId:'',projectId:'',botId:'',projects:[],bots:[]}),list:() => [example,{
    ...example,id:'archive',script:'/examples/archive.py',result:'Paused',loaded:false,paused:true
  }]}},
  failure:{requests:{scope:() => ({workspaceId:'',projectId:'',botId:'',projects:[],bots:[]}),list:() => [{
    ...example,id:'check',script:'/examples/check_feed.py',result:'Failed',lastResult:'Failed',failed:true
  }]}}
})
