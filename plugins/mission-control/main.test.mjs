import test from 'node:test'
import assert from 'node:assert/strict'
import { buildBoard, activityOf, ago, tally, matchesQuery, projectName, summary, placeName, projectLabel } from './main.js'

const t = (id, over = {}) => ({
  id, projectPath: '/work/alpha', title: id, agent: 'claude', model: 'm', status: 'working',
  messages: [], createdAt: 1, updatedAt: 1, ...over,
})

test('status mode: urgent chats first, empty groups hidden', () => {
  const cols = buildBoard({ threads: [t('a', { status: 'running', updatedAt: 5 }), t('b', { status: 'waiting' }), t('c', { status: 'running', updatedAt: 9 })] })
  assert.deepEqual(cols.map(c => c.status), ['waiting', 'running'])
  assert.deepEqual(cols[1].cards.map(c => c.thread.id), ['c', 'a'])
})

test('project mode: a column per project, open ones included while empty', () => {
  const cols = buildBoard({
    threads: [t('a'), t('b', { projectPath: '/work/beta' })],
    groupBy: 'project', openProjects: ['/work/alpha', '/work/gamma'],
  })
  assert.deepEqual(cols.map(c => c.title), ['alpha', 'gamma', 'beta'])
  assert.equal(cols[1].cards.length, 0)
})

test('agent mode groups by agent', () => {
  const cols = buildBoard({ threads: [t('a'), t('b', { agent: 'codex' })], groupBy: 'agent' })
  assert.deepEqual(cols.map(c => c.title).sort(), ['Claude Code', 'Codex'])
})

test('sub-agents fold into their parent unless asked for, orphans stay', () => {
  const list = [t('p'), t('k', { parentId: 'p' }), t('o', { parentId: 'gone' })]
  const folded = buildBoard({ threads: list }).flatMap(c => c.cards)
  assert.deepEqual(folded.map(c => c.thread.id).sort(), ['o', 'p'])
  assert.equal(folded.find(c => c.thread.id === 'p').children.length, 1)
  const apart = buildBoard({ threads: list, showSubagents: true }).flatMap(c => c.cards)
  assert.equal(apart.length, 3)
})

test('filters: hidden projects, archived, query', () => {
  const list = [t('a'), t('b', { projectPath: '/work/beta' }), t('c', { archived: true })]
  const ids = o => buildBoard({ threads: list, ...o }).flatMap(c => c.cards).map(c => c.thread.id).sort()
  assert.deepEqual(ids({}), ['a', 'b'])
  assert.deepEqual(ids({ hiddenProjects: ['/work/beta'] }), ['a'])
  assert.deepEqual(ids({ showArchived: true }), ['a', 'b', 'c'])
  assert.deepEqual(ids({ query: 'BETA' }), ['b'])
})

test('activityOf prefers a pending approval, then a running tool, then text', () => {
  const agent = parts => t('x', { status: 'running', messages: [{ id: '1', role: 'agent', parts, createdAt: 1 }] })
  assert.match(activityOf(agent([{ type: 'text', text: 'hi' }, { type: 'approval', state: 'pending', command: 'rm -rf x', reason: '' }])), /^Approve: rm -rf x/)
  assert.equal(activityOf(agent([{ type: 'tool', tool: 'edit', target: 'a.ts', status: 'running' }])), 'edit a.ts')
  assert.equal(activityOf(agent([{ type: 'text', text: 'All done.' }])), 'All done.')
  assert.equal(activityOf(t('y', { messages: [{ id: '1', role: 'user', parts: [{ type: 'text', text: 'fix it' }], createdAt: 1 }] })), 'You: fix it')
  assert.equal(activityOf(t('z')), '')
})

test('small helpers', () => {
  assert.equal(ago(0, 4000), 'now')
  assert.equal(ago(0, 4 * 60_000), '4m')
  assert.equal(ago(0, 3 * 3_600_000), '3h')
  assert.equal(projectName('C:\\code\\mango'), 'mango')
  assert.equal(projectName(null), 'No project')
  assert.equal(matchesQuery(t('a'), ''), true)
  assert.deepEqual(tally([t('a', { status: 'waiting' }), t('b', { status: 'running' }), t('c', { archived: true, status: 'error' }), t('d', { parentId: 'b', status: 'running' })]),
    { total: 2, running: 2, waiting: 1, queued: 0, error: 0 })
})

test('summary only names what is happening', () => {
  assert.equal(summary({ total: 3, running: 2, queued: 0, waiting: 1, error: 0 }), '2 running · 1 needs you')
  assert.equal(summary({ total: 3, running: 0, queued: 1, waiting: 2, error: 1 }), '1 running · 2 need you · 1 failed')
  assert.equal(summary({ total: 3, running: 0, queued: 0, waiting: 0, error: 0 }), 'All quiet')
  assert.equal(summary({ total: 0, running: 0, queued: 0, waiting: 0, error: 0 }), '')
})

test('remote projects name their environment', () => {
  const remote = 'env://6f1c9a/dev/home/agent/work/shop'
  assert.equal(placeName(remote), 'dev')
  assert.equal(placeName('/home/me/shop'), null)
  assert.equal(projectName(remote), 'shop')
  assert.equal(projectLabel(remote), 'shop on dev')
  assert.equal(projectLabel('/home/me/shop'), 'shop')
  const cols = buildBoard({ threads: [t('r', { projectPath: remote })], groupBy: 'project' })
  assert.equal(cols[0].title, 'shop on dev')
  assert.equal(matchesQuery(t('r', { projectPath: remote }), 'dev'), true)
})
