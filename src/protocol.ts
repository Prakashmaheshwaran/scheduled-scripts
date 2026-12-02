export type Schedule = {cadence: string; time: string}
export type Job = Schedule & {id: string; script: string; python: string; recorded: boolean; failed: boolean; paused: boolean; loaded: boolean; result: string; lastResult?:string}
export type Run = {key:string; started:number; duration:number|null; code:number|null; status:string}
declare module 'orca' {
  interface PluginRequests {
    list: {output: Job[]}
    create: {input: Schedule & {id?:string; script: string; python: string}; output: null}
    change: {input: {id: string; action: string}; output: null}
    history: {input: {id:string}; output: Run[]}
    logs: {input: {id: string; key?:string}; output: string}
    pick: {output: string}
    pickMany: {output: string[]}
  }
}
