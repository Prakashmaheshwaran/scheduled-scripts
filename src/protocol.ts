export type Schedule = {cadence: string; time: string}
export type Job = Schedule & {id: string; script: string; paused: boolean; loaded: boolean; result: string}
declare module 'orca' {
  interface PluginRequests {
    list: {output: Job[]}
    create: {input: Schedule & {script: string; python: string}; output: null}
    change: {input: {id: string; action: string}; output: null}
    logs: {input: {id: string}; output: string}
    pick: {output: string}
  }
}
