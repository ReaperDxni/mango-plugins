import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { agentTree, collectTurns, comparisonPictures, dashboardRows, replaySteps, windowLink, windowThread } from './main.js'

const ask = (text = 'Please review') => ({ role: 'user', parts: [{ type: 'text', text }] })
const reply = (id, parts = [], createdAt = 100) => ({ id, role: 'agent', createdAt, parts })
const thread = (id, messages, parentId) => ({ id, parentId, agent: 'codex', projectPath: '/work', messages })
const edit = text => ({ type: 'tool', target: '/work/file', tool: 'edit', status: 'ok', diff: [{ kind: 'add', text }] })

test('replay keeps the actual sequence and links each edit to its own patch without output or reasoning', () => {
  const [turn] = collectTurns([thread('main', [ask(), reply('1', [
    { type: 'text', text: 'Start' }, { type: 'thinking', text: 'secret' }, edit('first'),
    { type: 'approval', state: 'allowed', command: 'secret' },
    { type: 'notice', level: 'info', text: 'Ready' }, { ...edit('second'), output: 'secret' },
    { type: 'text', text: 'End' },
  ])])])
  const steps = replaySteps(turn)
  assert.deepEqual(steps.map(s => s.kind), ['request', 'text', 'tool', 'approval', 'notice', 'tool', 'text', 'outcome'])
  assert.deepEqual(steps.filter(s => s.tool).map(s => turn.patches.get(s.path)[s.patch][0].text), ['first', 'second'])
  assert.doesNotMatch(JSON.stringify(steps), /secret/)
})

test('subagent tree starts at the root and only links explicit delegations to a prompt', () => {
  const spawn = childId => ({ type: 'tool', childId, tool: 'other' })
  const turns = collectTurns([
    thread('root', [ask(), reply('1', [spawn('child')]), ask(), reply('2', [], 250)]),
    thread('child', [ask(), reply('3')], 'root'),
    thread('leaf', [reply('4')], 'child'),
    thread('other', [reply('5')]),
  ])
  assert.deepEqual(agentTree(turns, 'leaf').map(r => [r.turn.threadId, r.depth, r.origin?.promptNumber]), [
    ['root', 0, undefined], ['child', 1, 1], ['leaf', 2, undefined],
  ])
  assert.equal(agentTree(collectTurns([thread('a', [reply('a')], 'b'), thread('b', [reply('b')], 'a')]), 'a').length, 2)
})

test('image comparison keeps chronological attachments, GIFs and local Markdown images only', () => {
  const turns = collectTurns([thread('a', [
    { ...ask(), attachments: [{ name: 'first.gif', path: '/saved/1', thumb: 'bad' }] }, reply('1'),
    ask('![mock](./search.png) and ![hosted](https://example.com/image.png)\n```\n![example](hidden.jpg)\n```'),
    reply('2', [{ type: 'tool', images: [{ name: 'last.webp', path: '/saved/2' }] }], 200),
  ])])
  const pictures = comparisonPictures(turns)
  assert.deepEqual(pictures.map(p => p.prompt), [1, 2, 2])
  assert.deepEqual(pictures.map(p => p.path), ['/saved/1', './search.png', '/saved/2'])
  assert.equal(pictures[0].mime, 'image/gif')
})

test('dashboard aggregates matching prompts, differentiates partial data and uses one live reading', () => {
  const turns = collectTurns([
    thread('one', [ask(), { ...reply('1', [edit('new')]), elapsedMs: 200, outcome: 'error', usage: { input: 20, costUsd: 0 } }]),
    { ...thread('two', [ask(), reply('2', [{ type: 'tool', tool: 'bash', status: 'error' }])]), status: 'running' },
  ])
  const readings = new Map([['two', { id: turns.find(t => t.threadId === 'two').id, usage: { output: 13 } }]])
  const [row] = dashboardRows(turns, 'projectPath', readings)
  assert.deepEqual(row, { key: '/work', count: 2, chats: 2, duration: 200, partial: true, tokens: 33, tokenReports: 2,
    costUsd: 0, costReports: 1, failed: 1, toolErrors: 1, added: 1, removed: 0, edits: 1, patches: 1 })
  assert.equal(dashboardRows(turns.slice(1), 'agent')[0].duration, null)
})

test('window snapshots exclude private blocks, answers, original image data and arbitrary tool fields', () => {
  const data = thread('x', [ask(), reply('1', [
    { type: 'thinking', text: 'secret' }, { type: 'approval', state: 'pending', command: 'secret' },
    { type: 'question', answers: ['secret'] }, { ...edit('ok'), output: 'secret', images: [{ name: 'x.gif', path: 'image', thumb: 'secret' }] },
  ])])
  const copy = windowThread(data)
  assert.doesNotMatch(JSON.stringify(copy), /secret/)
  assert.equal(collectTurns([copy])[0].patches.get('file')[0][0].text, 'ok')
})

test('cross-window subscriptions deduplicate, route chat navigation to the owner and remove closed windows', async t => {
  const make = (self, chats) => {
    const calls = []
    let dispose
    const link = windowLink({
      chat: { list: () => chats, show: id => calls.push(['show', id]) },
      stores: { byId: () => ({ self, focus: id => calls.push(['focus', id]) }) },
      vue: { ref: value => ({ value }), computed: fn => ({ get value() { return fn() } }) },
      onDispose: fn => { dispose = fn },
    }, { value: new Map() })
    const close = () => { dispose?.(); dispose = null }
    t.after(close)
    return { ...link, calls, close }
  }
  async function until(fn) {
    for (let i = 0; i < 100 && !fn(); i++) await wait(10)
    assert.ok(fn())
  }
  const main = make('main', [thread('same', [reply('one')])])
  const other = make('second', [thread('same', [reply('other')]), thread('remote', [reply('2')]),
    { ...thread('old', [reply('3')]), archived: true }])
  main.subscribe()
  await until(() => main.threads().has('remote'))
  assert.equal(main.threads().get('same').messages[0].id, 'one')
  assert.equal(main.threads().size, 2)
  main.show('remote', main.threads().get('remote').owner)
  await until(() => other.calls.length > 0)
  assert.deepEqual(other.calls, [['show', 'remote']])
  assert.deepEqual(main.calls, [['focus', 'second']])
  main.unsubscribe()
  assert.equal(main.threads().size, 1)
  main.subscribe()
  await until(() => main.threads().size === 2)
  other.close()
  await until(() => main.threads().size === 1)
})
