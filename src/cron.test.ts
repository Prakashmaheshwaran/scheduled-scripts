import {assert, test} from 'orca/testing'
import {cronIntervals, describeCron, nextCronRun, parseCron} from './cron.mjs'

test('expands expressions into launchd calendar triggers', () => {
  assert.deepEqual(cronIntervals('0 9 * * 1-5'), [1,2,3,4,5].map(Weekday => ({Minute:0, Hour:9, Weekday})))
  // A wildcard hour needs no Hour key, so every-minute work stays small.
  assert.deepEqual(cronIntervals('*/15 * * * *'), [0,15,30,45].map(Minute => ({Minute})))
  assert.deepEqual(cronIntervals('0 9 1 * *'), {Minute:0, Hour:9, Day:1})
  assert.deepEqual(cronIntervals('0 9 * * 0'), {Minute:0, Hour:9, Weekday:0})
})

test('keeps the cron OR between day of month and weekday', () => {
  assert.deepEqual(cronIntervals('0 9 1 * mon'), [
    {Minute:0, Hour:9, Day:1},
    {Minute:0, Hour:9, Weekday:1}
  ])
})

test('reads names, steps, lists and macros', () => {
  assert.deepEqual(parseCron('0 9 * jan-mar mon,wed').months, [1,2,3])
  assert.deepEqual(parseCron('0 9 * JAN-MAR MON,WED').weekdays, [1,3])
  assert.deepEqual(parseCron('5/20 * * * *').minutes, [5,25,45])
  assert.deepEqual(parseCron('@daily').expression, '0 0 * * *')
})

test('rejects malformed expressions with a readable reason', () => {
  assert.throws(() => parseCron('0 9 * * * *'), /five fields/)
  assert.throws(() => parseCron('61 * * * *'), /between 0 and 59/)
  assert.throws(() => parseCron('*/0 * * * *'), /above zero/)
  assert.throws(() => parseCron('0 9 * * mon-fri-1'), /too many dashes/)
  assert.throws(() => cronIntervals('* 9-17 * * 1-5'), /limit is 1000/)
})

test('describes the common shapes in words', () => {
  assert.equal(describeCron('0 9 * * *'), 'Every day at 09:00')
  assert.equal(describeCron('30 8 * * 1-5'), 'Every weekday at 08:30')
  assert.equal(describeCron('0 9 * * 1'), 'Every Mon at 09:00')
  assert.equal(describeCron('*/15 * * * *'), 'Every 15 minutes')
  assert.equal(describeCron('0 * * * *'), 'Every hour at :00')
  assert.equal(describeCron('5 4 1,15 * *'), 'Cron 5 4 1,15 * *')
})

test('finds the next run in local time', () => {
  const monday = new Date(2026,0,5,10,0,0) // Monday
  assert.equal(nextCronRun('0 9 * * 1-5', monday)?.toISOString(), new Date(2026,0,6,9,0,0).toISOString())
  assert.equal(nextCronRun('0 9 * * 1-5', new Date(2026,0,5,8,0,0))?.toISOString(), new Date(2026,0,5,9,0,0).toISOString())
  assert.equal(nextCronRun('0 9 15 * mon', monday)?.toISOString(), new Date(2026,0,12,9,0,0).toISOString())
  assert.equal(nextCronRun('0 9 31 2 *', monday), null)
})
