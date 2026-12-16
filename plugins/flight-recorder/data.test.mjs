import test from 'node:test'
import assert from 'node:assert/strict'
import { chatFolders, chatState, countChats, duration, collectTurns, filterTurns } from './main.js'

const text = text => ({ type: 'text', text })
const user = prompt => ({ role: 'user', parts: [text(prompt)] })
const reply = (createdAt, parts, extra = {}) => ({ id: String(createdAt), role: 'agent', createdAt, parts, ...extra })
const chat = (id, messages, extra = {}) => ({
  id, projectPath: '/work/store', title: 'Checkout', agent: 'codex', model: 'm', status: 'working', messages, ...extra,
})

test('interleaves turns across chats and keeps live status on the last unfinished message', () => {
  const turns = collectTurns([
    chat('a', [
      user('First'), reply(1, [text('Ready')], { outcome: 'done', elapsedMs: 0 }),
      user('Second'), reply(3, []),
    ], { status: 'waiting' }),
    chat('b', [reply(2, [], { outcome: 'stopped' })], { status: 'error' }),
    chat('c', [reply(4, [])], { archived: true }),
  ])
  assert.deepEqual(turns.map(t => [t.threadId, t.time, t.status, t.request, t.elapsedMs]), [
    ['a', 3, 'waiting', 'Second', null],
    ['b', 2, 'stopped', '', null],
    ['a', 1, 'done', 'First', 0],
  ])
})

test('answers include text parts and tool records omit raw output', () => {
  const turns = collectTurns([chat('a', [user('check'), reply(1, [
    text('<tag>'), { type: 'thinking', text: 'private' }, { type: 'notice', text: 'internal' },
    { type: 'tool', tool: 'bash', target: 'npm test', status: 'error', summary: 'failed', output: 'trace' },
    text('End'),
  ], { outcome: 'error' })])])
  assert.equal(turns[0].answer, '<tag>\n\nEnd')
  assert.deepEqual(turns[0].tools, [{ tool: 'bash', target: 'npm test', status: 'error', summary: 'failed' }])
  for (const query of ['trace', 'private', 'internal']) assert.deepEqual(filterTurns(turns, { query }), [])
})

test('counts distinct successful edits using the parent worktree for nested agents', () => {
  const tool = (target, tool = 'edit', status = 'ok') => ({ type: 'tool', target, tool, status })
  const [turn] = collectTurns([
    chat('child', [reply(2, [
      tool('D:\\fix\\src\\a.js'), tool('./src/a.js', 'write'), tool('b.js', 'write'),
      tool('c', 'read'), tool('d', 'edit', 'error'), tool('e', 'write', 'running'),
      tool('/work/store/f'), tool(''),
    ])], { parentId: 'parent' }),
    chat('parent', [], { parentId: 'root' }),
    chat('root', [], { worktree: 'D:\\fix', branch: 'fix' }),
  ])
  assert.deepEqual(turn.files, ['src/a.js', 'b.js', '/work/store/f'])
  assert.equal(turn.parentId, 'parent')
  assert.equal(turn.branch, 'fix')
  assert.equal(turn.tools.length, 8)
})

test('incomplete history, repeated message IDs and background tasks keep distinct records', () => {
  assert.deepEqual(collectTurns(null), [])
  const turns = collectTurns([null, {}, chat('a', [
    null, user('first'), reply(1, [null]), reply(1, null), user('ignored'), reply(2, [], { idle: true }),
    { role: 'agent', parts: [{}] },
  ], { status: 'running' }), chat('b', [reply(1, [])])])
  assert.equal(new Set(turns.map(t => t.id)).size, 5)
  assert.deepEqual(turns.map(t => t.request), ['', 'first', '', '', ''])
  assert.deepEqual(turns.map(t => t.status), ['unknown', 'unknown', 'unknown', 'unknown', 'running'])
})

test('combines exact filters, inclusive time and case-insensitive words across fields', () => {
  const turns = collectTurns([
    chat('a', [user('New cart'), reply(100, [
      text('Updated'), { type: 'tool', tool: 'write', target: 'settings.js', status: 'ok', summary: 'created' },
    ], { outcome: 'done' })]),
    chat('b', [reply(200, [])], { projectPath: '/work/app', agent: 'claude', status: 'running' }),
  ])
  const options = { projectPath: '/work/store', agent: 'codex', status: 'done', after: 100, editsOnly: true,
    query: '  checkout  CART\nSettings.js   created UpdaTed ' }
  assert.deepEqual(filterTurns(turns, options), [turns[1]])
  for (const override of [{ after: 101 }, { query: 'cart missing' }, { status: 'running' }, { agent: 'claude' }, { projectPath: '/work/app' }]) {
    assert.deepEqual(filterTurns(turns, { ...options, ...override }), [])
  }
  assert.deepEqual(filterTurns(turns, { editsOnly: true }), [turns[1]])
  assert.deepEqual(filterTurns(turns, { projectPath: '', agent: '', status: '', query: ' ' }), turns)
})

test('number prompts within each chat before filtering and skip background updates', () => {
  const turns = collectTurns([
    chat('a', [user('First'), reply(1, []), reply(2, [], { idle: true }), user('Second'), reply(4, [])]),
    chat('b', [user(''), reply(3, [])]),
  ])
  assert.deepEqual(turns.map(t => [t.promptNumber, t.promptCount]), [[2, 2], [1, 1], [null, 2], [1, 2]])
  assert.equal(filterTurns(turns, { after: 4 })[0].promptNumber, 2)
})

test('folders separate same-titled chats and retain prompt order and numbering after filtering', () => {
  const turns = collectTurns([
    chat('a', [user('First'), reply(1, []), user('Second'), reply(4, [])]),
    chat('b', [user('Other'), reply(3, [])]),
  ])
  const folders = chatFolders(turns)
  assert.deepEqual(folders.map(group => group.map(t => t.time)), [[4, 1], [3]])
  assert.equal(chatFolders(filterTurns(turns, { after: 2 }))[0][0].promptNumber, 2)
  assert.deepEqual(chatFolders([]), [])
})

test('chat states distinguish unread results, idle chats and manual completion', () => {
  const messages = [reply(1, [], { outcome: 'done' }), reply(2, [], { idle: true })]
  for (const status of ['working', 'done']) {
    assert.equal(chatState({ messages, status, seen: false }), 'finished')
    assert.equal(chatState({ messages, status, seen: true }), status)
    assert.equal(chatState({ status, messages: [reply(1, [])], seen: false }), 'finished')
    assert.equal(chatState({ status, messages: [user('follow up')] }), status)
  }
  for (const status of ['waiting', 'queued', 'running', 'error']) {
    assert.equal(chatState({ messages, status }), status)
  }
  const approval = { type: 'approval', state: 'pending' }
  const running = { status: 'running', messages: [reply(3, [approval])] }
  assert.equal(chatState(running), 'waiting')
  approval.state = 'allowed'
  assert.equal(chatState(running), 'running')
})

test('chat counters count folders once and ignore unrelated chats', () => {
  const states = new Map([['a', 'finished'], ['b', 'done'], ['c', 'running']])
  const turns = ['a', 'b', 'a'].map(threadId => ({ threadId }))
  assert.deepEqual(countChats(turns, states), { all: 2, finished: 1, done: 1 })
})

test('chat time sums six prompts before filtering, excluding pauses, idle work and other chats', () => {
  const messages = Array.from({ length: 6 }, (_, i) => [
    user('Task ' + i), reply(10000000 * (i + 1), [], { elapsedMs: 610500, outcome: i === 1 ? 'error' : 'done' }),
  ]).flat()
  messages.push(reply(61000000, [], { idle: true, elapsedMs: 50000 }))
  const turns = collectTurns([chat('a', messages), chat('b', [user('Child'), reply(2, [], { elapsedMs: 900 })], { parentId: 'a' })])
  const [last] = filterTurns(turns, { query: 'Task 5', after: 59999999 })
  assert.equal(last.promptCount, 6)
  assert.deepEqual(last.timing, { timedPrompts: 6, totalMs: 3663000 })
  assert.equal(duration(last.timing.totalMs), '1h 1m 3s')
  assert.equal(duration(turns.at(-1).timing.totalMs), '<1s')
})

test('incomplete timing distinguishes zero from unavailable and updates after completion', () => {
  const pending = reply(2, [])
  const thread = chat('a', [user('First'), reply(1, [], { elapsedMs: 0 }), user('Next'), pending])
  assert.deepEqual(collectTurns([thread])[0].timing, { timedPrompts: 1, totalMs: 0 })
  assert.equal(duration(0), '0s')
  assert.equal(collectTurns([chat('b', [user('New'), pending])])[0].timing.totalMs, null)
  pending.elapsedMs = 90000
  assert.deepEqual(collectTurns([thread])[0].timing, { timedPrompts: 2, totalMs: 90000 })
})
