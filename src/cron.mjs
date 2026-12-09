// Cron expressions become launchd StartCalendarInterval entries: one trigger per
// matching minute in a week. launchd has no expression syntax of its own, so the
// list is expanded here and very frequent expressions are refused rather than
// turning into thousands of triggers.
const LIMIT = 1000
const MONTHS = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec']
const WEEKDAYS = ['sun','mon','tue','wed','thu','fri','sat']
const MACROS = {
  hourly: '0 * * * *', daily: '0 0 * * *', midnight: '0 0 * * *', weekly: '0 0 * * 0',
  monthly: '0 0 1 * *', yearly: '0 0 1 1 *', annually: '0 0 1 1 *'
}
const FIELDS = [
  {key:'minutes', name:'Minute', min:0, max:59},
  {key:'hours', name:'Hour', min:0, max:23},
  {key:'days', name:'Day of month', min:1, max:31},
  {key:'months', name:'Month', min:1, max:12, names:MONTHS},
  {key:'weekdays', name:'Weekday', min:0, max:7, names:WEEKDAYS}
]
const WEEKDAY_LABEL = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
const cache = new Map()

function value(text, field) {
  const name = field.names?.indexOf(text.toLowerCase())
  if (name !== undefined && name >= 0) return name + (field.key === 'months' ? 1 : 0)
  if (!/^\d+$/.test(text)) throw Error(`${field.name} “${text}” is not a number${field.names?.length ? ' or a known name' : ''}.`)
  return Number(text)
}

function expand(text, field) {
  const values = new Set()
  for (const part of text.split(',')) {
    if (!part) throw Error(`${field.name} has an empty value.`)
    const [range, stepText, extra] = part.split('/')
    if (extra !== undefined) throw Error(`${field.name} “${part}” has too many slashes.`)
    let step = 1
    if (stepText !== undefined) {
      if (!/^\d+$/.test(stepText) || Number(stepText) === 0) throw Error(`${field.name} step must be a whole number above zero.`)
      step = Number(stepText)
    }
    let from
    let to
    if (range === '*') [from, to] = [field.min, field.max]
    else {
      const [start, end, more] = range.split('-')
      if (more !== undefined) throw Error(`${field.name} range “${range}” has too many dashes.`)
      from = value(start, field)
      to = end === undefined ? (stepText === undefined ? from : field.max) : value(end, field)
    }
    for (const [label, n] of [['start', from], ['end', to]]) {
      if (n < field.min || n > field.max) throw Error(`${field.name} ${label} must be between ${field.min} and ${field.max}.`)
    }
    if (from > to) throw Error(`${field.name} range “${range}” runs backwards.`)
    for (let n = from; n <= to; n += step) values.add(n)
  }
  if (field.key === 'weekdays') {
    if (values.has(7)) { values.delete(7); values.add(0) }
  }
  const sorted = Array.from(values).sort((a, b) => a - b)
  if (!sorted.length) throw Error(`${field.name} matched no values.`)
  return {values:sorted, wildcard:sorted.length === (field.key === 'weekdays' ? 7 : field.max - field.min + 1)}
}

export function parseCron(input) {
  if (typeof input !== 'string' || !input.trim()) throw Error('Enter a cron expression.')
  const trimmed = input.trim().replace(/\s+/g, ' ')
  const lower = trimmed.toLowerCase()
  const macro = lower.startsWith('@') ? MACROS[lower.slice(1)] : undefined
  if (lower.startsWith('@') && !macro) throw Error(`Unknown shortcut ${trimmed}. Use @hourly, @daily, @weekly, @monthly or @yearly.`)
  const expression = macro || trimmed
  const parts = expression.split(' ')
  if (parts.length === 6) throw Error('Use five fields: minute hour day month weekday. Seconds are not supported.')
  if (parts.length !== 5) throw Error('A cron expression needs five fields: minute hour day month weekday.')
  const cached = cache.get(expression.toLowerCase())
  if (cached) return cached
  const parsed = {expression}
  FIELDS.forEach((field, i) => {
    const {values, wildcard} = expand(parts[i], field)
    parsed[field.key] = values
    if (field.key === 'days') parsed.dayRestricted = !wildcard
    if (field.key === 'weekdays') parsed.weekdayRestricted = !wildcard
  })
  parsed.monthRestricted = parsed.months.length !== 12
  if (cache.size > 200) cache.clear()
  cache.set(expression.toLowerCase(), parsed)
  return parsed
}

export function cronIntervals(expression) {
  const parsed = parseCron(expression)
  const groups = parsed.dayRestricted && parsed.weekdayRestricted
    // Cron ORs day-of-month and weekday when both are restricted; launchd ANDs
    // the keys inside one entry, so each half becomes its own entry.
    ? [{days:parsed.days, weekdays:null}, {days:null, weekdays:parsed.weekdays}]
    : [{days:parsed.dayRestricted ? parsed.days : null, weekdays:parsed.weekdayRestricted ? parsed.weekdays : null}]
  const entries = []
  for (const group of groups) {
    const dayParts = group.days
      ? group.days.map(Day => ({Day}))
      : group.weekdays ? group.weekdays.map(Weekday => ({Weekday})) : [{}]
    const monthParts = parsed.monthRestricted ? parsed.months.map(Month => ({Month})) : [{}]
    // Every hour needs no Hour key: launchd treats a missing hour as all of them.
    const hourParts = parsed.hours.length === 24 ? [null] : parsed.hours
    for (const month of monthParts) {
      for (const day of dayParts) {
        for (const Hour of hourParts) {
          for (const Minute of parsed.minutes) entries.push({Minute, ...(Hour === null ? {} : {Hour}), ...day, ...month})
        }
      }
    }
  }
  if (entries.length > LIMIT) {
    throw Error(`This expression needs ${entries.length} launchd triggers; the limit is ${LIMIT}. Use a coarser minute step, like */15.`)
  }
  return entries.length === 1 ? entries[0] : entries
}

function time(minutes, hours) {
  return `${String(hours[0]).padStart(2, '0')}:${String(minutes[0]).padStart(2, '0')}`
}
function weekly(weekdays) {
  return weekdays.map(day => WEEKDAY_LABEL[day]).join(', ')
}

export function describeCron(expression) {
  const parsed = parseCron(expression)
  const one = parsed.minutes.length === 1 && parsed.hours.length === 1 && !parsed.monthRestricted
  if (one && !parsed.dayRestricted && !parsed.weekdayRestricted) return `Every day at ${time(parsed.minutes, parsed.hours)}`
  if (one && !parsed.dayRestricted && parsed.weekdays.length === 5 && parsed.weekdays.every(day => day >= 1 && day <= 5)) return `Every weekday at ${time(parsed.minutes, parsed.hours)}`
  if (one && !parsed.dayRestricted && parsed.weekdays.length === 1) return `Every ${WEEKDAY_LABEL[parsed.weekdays[0]]} at ${time(parsed.minutes, parsed.hours)}`
  if (one && !parsed.dayRestricted && parsed.weekdays.length > 1) return `Every ${weekly(parsed.weekdays)} at ${time(parsed.minutes, parsed.hours)}`
  if (parsed.minutes.length === 1 && parsed.hours.length === 24 && !parsed.dayRestricted && !parsed.weekdayRestricted && !parsed.monthRestricted) {
    return `Every hour at :${String(parsed.minutes[0]).padStart(2, '0')}`
  }
  const step = parsed.minutes.length > 1 && parsed.minutes.every((minute, i, all) => i === 0 || minute - all[i-1] === all[1] - all[0]) ? parsed.minutes[1] - parsed.minutes[0] : 0
  if (step && 60 % step === 0 && parsed.minutes.length === 60 / step && parsed.hours.length === 24 && !parsed.dayRestricted && !parsed.weekdayRestricted && !parsed.monthRestricted) {
    return `Every ${step} minutes`
  }
  return `Cron ${parsed.expression}`
}

export function nextCronRun(expression, from = new Date()) {
  const parsed = parseCron(expression)
  const start = new Date(from.getTime())
  start.setSeconds(0, 0)
  start.setMinutes(start.getMinutes() + 1)
  for (let offset = 0; offset < 1462; offset++) {
    const day = new Date(start)
    day.setDate(start.getDate() + offset)
    if (parsed.monthRestricted && !parsed.months.includes(day.getMonth() + 1)) continue
    const matchDay = parsed.days.includes(day.getDate())
    const matchWeekday = parsed.weekdays.includes(day.getDay())
    const dayMatches = parsed.dayRestricted && parsed.weekdayRestricted
      ? matchDay || matchWeekday
      : parsed.dayRestricted ? matchDay : parsed.weekdayRestricted ? matchWeekday : true
    if (!dayMatches) continue
    for (const hour of parsed.hours) {
      for (const minute of parsed.minutes) {
        const candidate = new Date(day)
        candidate.setHours(hour, minute, 0, 0)
        if (candidate.getTime() > from.getTime()) return candidate
      }
    }
  }
  return null
}
