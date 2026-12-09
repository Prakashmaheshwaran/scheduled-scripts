// A local agent entry point. Uses the same plist writer and reader as the panel.
import {parseArgs} from 'node:util'
import {list,save} from './worker.mjs'

const usage = 'node src/agent.mjs list|create [--project-id ID] [--bot-id ID]\nFor create, add --script PATH --python PATH --cadence hourly|daily|weekdays|custom --time HH:MM|"CRON".'
try {
  const [command,...args] = process.argv.slice(2)
  const keys = command === 'create' ? ['project-id','bot-id','script','python','cadence','time'] : ['project-id','bot-id']
  const {values} = parseArgs({args,options:Object.fromEntries(keys.map(key=>[key,{type:'string'}]))})
  const tags = {projectId:values['project-id'],botId:values['bot-id']}
  if (command === 'list') console.log(JSON.stringify(await list(tags),null,2))
  else if (command === 'create') {
    for (const key of ['script','python','cadence','time']) if (!values[key]) throw Error(usage)
    const id = await save({...values,...tags})
    console.log(JSON.stringify({id,...tags}))
  } else throw Error(usage)
} catch (e) { console.error(e.message); process.exitCode=1 }
