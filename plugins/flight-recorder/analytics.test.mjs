import test from 'node:test'
import assert from 'node:assert/strict'
import { collectTurns, chatAnalytics, liveStart, filterTurns } from './main.js'

const ask = (time = 100) => ({ role: 'user', createdAt: time, parts: [{ type: 'text', text: 'Change it' }] })
const reply = (id, fields = {}) => ({ role: 'agent', id, createdAt: 200, parts: [], ...fields })
const collect = (messages, status = 'working') => collectTurns([{ id: 'one', projectPath: '/work', messages, status }])

test('usage distinguishes missing values from reported zero, even across mixed replies', () => {
  const unknown = chatAnalytics(collect([ask(), reply('a')]))
  assert.equal(unknown.tokens, null)
  assert.equal(unknown.costUsd, null)

  const stats = chatAnalytics(collect([
    ask(), reply('a', { usage: { input: 20, output: 13 } }),
    ask(), reply('b', { usage: { input: 0, output: 0, costUsd: 0 } }),
    ask(), reply('c', { usage: { input: -1, output: Infinity, costUsd: NaN } }),
  ]))
  assert.equal(stats.costUsd, 0)
  assert.equal(stats.costReports, 1)
  assert.equal(stats.tokenReports, 2)
  assert.deepEqual([stats.input, stats.output, stats.tokens], [20, 13, 33])
  assert.deepEqual(stats.rows.map(r => [r.tokens, r.costUsd]), [[33, null], [0, 0], [null, null]])
})

test('the latest live reading counts once and belongs only to its active reply', () => {
  const finished = reply('a', { usage: { input: 2, output: 3, costUsd: 0.25 }, elapsedMs: 200, outcome: 'done' })
  const liveReply = reply('b', { createdAt: 600 })
  const messages = [ask(), finished, ask(500), liveReply]
  const turns = collect(messages, 'running')
  const live = { id: turns[0].id, usage: { input: 40, output: 10, costUsd: 0.5 } }
  assert.equal(chatAnalytics(turns, live).tokens, 55)
  assert.equal(chatAnalytics(turns, live).costUsd, 0.75)
  assert.equal(chatAnalytics(turns, { ...live, id: 'previous' }).tokens, 5)
  liveReply.usage = { input: 44, output: 11, costUsd: 0.6 }
  assert.equal(chatAnalytics(collect(messages, 'running'), live).tokens, 60)
  liveReply.outcome = 'done'
  liveReply.elapsedMs = 800
  assert.equal(chatAnalytics(collect(messages), live).costUsd, 0.85)
})

test('live clock uses the request start and keeps the full chat time when filtered', () => {
  const messages = [ask(), reply('a', { outcome: 'done', elapsedMs: 300 }), ask(800), reply('b', { createdAt: 900 })]
  for (const status of ['running', 'waiting']) {
    const turns = collect(messages, status)
    assert.equal(liveStart(turns[0]), 800)
    const [older] = filterTurns(turns, { status: 'done' })
    assert.equal(liveStart(older), null)
    assert.equal(older.activeStart, 800)
    assert.equal(older.timing.totalMs, 300)
  }
  messages.at(-1).elapsedMs = 400
  const recorded = collect(messages, 'running')
  assert.equal(recorded[0].activeStart, null)
  assert.equal(recorded[0].timing.totalMs, 700)
  assert.equal(liveStart(collect([reply('missing', { createdAt: undefined })], 'running')[0]), null)
})

test('files are distinct, recorded edits accumulate and tool errors differ from failed turns', () => {
  const edit = (target, status = 'ok') => ({
    type: 'tool', tool: 'edit', status, target,
    diff: [{ kind: 'add' }, { kind: 'del' }, { kind: 'ctx' }, { kind: 'add' }],
  })
  const stats = chatAnalytics(collect([
    ask(), reply('a', { outcome: 'done', parts: [edit('src/main.js'), edit('x', 'error')] }),
    ask(), reply('b', { outcome: 'error', parts: [
      edit('/work/src/main.js'), { type: 'tool', tool: 'write', target: 'README.md', status: 'ok' },
      { type: 'tool', tool: 'bash', target: 'test', status: 'error' },
    ] }),
  ]))
  assert.deepEqual([stats.files, stats.edits, stats.patches], [2, 3, 2])
  assert.deepEqual([stats.added, stats.removed], [4, 2])
  assert.deepEqual([stats.failed, stats.toolErrors], [1, 2])
})
