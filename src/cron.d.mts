export type CronFields = {
  expression: string
  minutes: number[]
  hours: number[]
  days: number[]
  months: number[]
  weekdays: number[]
  dayRestricted: boolean
  weekdayRestricted: boolean
  monthRestricted: boolean
}
export type CalendarInterval = {Minute?: number; Hour?: number; Day?: number; Month?: number; Weekday?: number}
export function parseCron(expression: string): CronFields
export function cronIntervals(expression: string): CalendarInterval | CalendarInterval[]
export function describeCron(expression: string): string
export function nextCronRun(expression: string, from?: Date): Date | null
