import test from 'node:test'
import assert from 'node:assert/strict'
import { planProgress, reorder, applyEditMode, openChat, otherDisplay, statusToast, turnDetails, duration, boardStatus, projectLabels, buildBoard, activityOf, ago, tally, matchesQuery, projectName, summary, filterCards, placeName, projectLabel, statusLabel, pendingApprovals, decideApproval, usageOf, addUsage, formatTokens, formatCost, usageLine, contextPct, summaryText, pendingQuestion, STATUS_GROUPS, RECENT_COUNT } from './main.js'

/** The board without its "Last used" group, so Idle contains all inactive chats. */
const statusBoard = o => buildBoard({ ...o, hiddenGroups: ['status:recent'] }).filter(c => c.status !== 'recent')

const t = (id, over = {}) => ({
  id, projectPath: '/work/alpha', title: id, agent: 'claude', model: 'm', status: 'working',
  messages: [], createdAt: 1, updatedAt: 1, ...over,
})

test('status mode: urgent chats first, empty groups hidden', () => {
  const cols = statusBoard({ threads: [t('a', { status: 'running', updatedAt: 5 }), t('b', { status: 'waiting' }), t('c', { status: 'running', updatedAt: 9 })] })
  assert.deepEqual(cols.map(c => c.status), ['running', 'waiting'])
  assert.deepEqual(cols[0].cards.map(c => c.thread.id), ['a', 'c'])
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
  const folded = statusBoard({ threads: list }).flatMap(c => c.cards)
  assert.deepEqual(folded.map(c => c.thread.id).sort(), ['o', 'p'])
  assert.equal(folded.find(c => c.thread.id === 'p').children.length, 1)
  const apart = statusBoard({ threads: list, showSubagents: true }).flatMap(c => c.cards)
  assert.equal(apart.length, 3)
})

test('filters: hidden projects, archived, query', () => {
  const list = [t('a'), t('b', { projectPath: '/work/beta' }), t('c', { archived: true })]
  const ids = o => statusBoard({ threads: list, ...o }).flatMap(c => c.cards).map(c => c.thread.id).sort()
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
  assert.equal(summary({ total: 3, running: 0, queued: 1, waiting: 2, error: 1 }), '1 queued · 2 need you · 1 failed')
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

const agentMsg = (id, parts, usage) => ({ id, role: 'agent', parts, createdAt: 1, usage })

test('each approval targets its own live message and part, even after an insertion', () => {
  const first = { type: 'approval', state: 'pending', id: 'a', command: 'ls', reason: 'Inspect files' }
  const second = { type: 'approval', state: 'pending', id: 'b', title: 'Allow network access?' }
  const thread = t('chat', { status: 'waiting', messages: [
    agentMsg('old', [{ ...first, state: 'allowed' }]), agentMsg('m', [first, second]),
  ] })
  const calls = []
  const mango = { chat: { get: id => id === thread.id && thread }, stores: { threads: {
    resolveApproval(...args) {
      calls.push(args)
      thread.messages[1].parts[args[2]].state = args[3] ? 'allowed' : 'denied'
    },
  } } }
  const [a, b] = pendingApprovals(thread)
  assert.equal(a.reason, 'Inspect files')
  assert.equal(b.title, second.title)
  thread.messages[1].parts.unshift({ type: 'text' })
  assert.equal(decideApproval(mango, 'chat', b, false), true)
  assert.equal(decideApproval(mango, 'chat', b, true), false)
  first.command = 'pwd'
  assert.equal(decideApproval(mango, 'chat', a, true), false)
  assert.equal(decideApproval(mango, 'chat', pendingApprovals(thread)[0], true), true)
  assert.deepEqual(calls, [['chat', 'm', 2, false], ['chat', 'm', 1, true]])
  assert.deepEqual(pendingApprovals(thread), [])
})

test('a folded subagent with a live approval appears in Needs you until resolved', () => {
  const part = { type: 'approval', state: 'pending', command: 'ls' }
  const child = t('child', { parentId: 'parent', status: 'running', messages: [agentMsg('m', [part])] })
  const board = () => statusBoard({ threads: [t('parent'), child], showSubagents: false })
  assert.equal(board().find(c => c.status === 'waiting').cards[0].thread.id, child.id)
  part.state = 'cancelled'
  assert.equal(board()[0].cards[0].children[0].id, child.id)
})

test('usage adds up per chat, and cost stays unknown when never reported', () => {
  const withCost = t('a', { messages: [agentMsg('1', [], { input: 1000, output: 500, costUsd: 0.25 }), agentMsg('2', [], { input: 200, output: 100, costUsd: 0.5 })] })
  assert.deepEqual(usageOf(withCost), { tokens: 1800, costUsd: 0.75 })
  const noCost = t('b', { messages: [agentMsg('1', [], { input: 40, output: 10 })] })
  assert.deepEqual(usageOf(noCost), { tokens: 50, costUsd: null })
  assert.deepEqual(usageOf(t('c')), { tokens: 0, costUsd: null })
  assert.deepEqual(addUsage(usageOf(noCost), usageOf(withCost)), { tokens: 1850, costUsd: 0.75 })
  assert.deepEqual(addUsage(usageOf(noCost), usageOf(noCost)), { tokens: 100, costUsd: null })
})

test('usage formatting is short and honest', () => {
  assert.equal(formatTokens(950), '950')
  assert.equal(formatTokens(1500), '1.5k')
  assert.equal(formatTokens(38200), '38k')
  assert.equal(formatTokens(2_400_000), '2.4M')
  assert.equal(formatCost(0.4237), '$0.42')
  assert.equal(formatCost(0.004), '<$0.01')
  assert.equal(formatCost(0), '$0.00')
  assert.equal(formatCost(null), '')
  assert.equal(usageLine({ tokens: 38200, costUsd: 0.42 }), '$0.42 · 38k tokens')
  assert.equal(usageLine({ tokens: 900, costUsd: null }), '900 tokens')
  assert.equal(usageLine({ tokens: 0, costUsd: null }), '')
})

test('context fill is a clamped percentage, or null when unknown', () => {
  assert.equal(contextPct(t('a', { context: { used: 50_000, max: 200_000, at: 1 } })), 25)
  assert.equal(contextPct(t('a', { context: { used: 300_000, max: 200_000, at: 1 } })), 100)
  assert.equal(contextPct(t('a', { context: { used: 5, max: 0, at: 1 } })), null)
  assert.equal(contextPct(t('a')), null)
})

test('pinned chats lead their group, and sort order is honoured', () => {
  const list = [t('a', { updatedAt: 1, title: 'Zed' }), t('b', { updatedAt: 3, title: 'Amy' }), t('c', { updatedAt: 2, title: 'Max' })]
  const ids = o => statusBoard({ threads: list, ...o })[0].cards.map(c => c.thread.id)
  assert.deepEqual(ids({}), ['b', 'c', 'a'])
  assert.deepEqual(ids({ sort: 'title' }), ['b', 'c', 'a'])
  assert.deepEqual(ids({ sort: 'recent' }), ['b', 'c', 'a'])
  assert.deepEqual(ids({ sort: 'title', pinned: ['a'] }), ['a', 'b', 'c'])
  assert.deepEqual(ids({ sort: 'recent', pinned: ['c', 'a'] }), ['c', 'a', 'b'])
})

test('summary can carry the total cost, and a copied summary lists the essentials', () => {
  assert.equal(summary({ total: 2, running: 1, queued: 0, waiting: 0, error: 0 }, 1.5), '1 running · $1.50')
  assert.equal(summary({ total: 0, running: 0, queued: 0, waiting: 0, error: 0 }, 1.5), '')
  assert.equal(summary({ total: 1, running: 0, queued: 0, waiting: 0, error: 0 }, null), 'All quiet')
  const text = summaryText(t('a', { title: 'Fix login', branch: 'main', status: 'running', messages: [agentMsg('1', [{ type: 'tool', tool: 'edit', target: 'a.ts', status: 'running' }])] }), { tokens: 12000, costUsd: 0.3 })
  assert.equal(text, 'Fix login\nalpha · main · Claude Code\nStatus: Running\nDoing: edit a.ts\nUsed: $0.30 · 12k tokens')
  assert.equal(statusLabel('waiting'), 'Needs you')
})

const askMsg = (id, q, state = 'pending') => agentMsg(id, [{ type: 'question', state, questions: Array.isArray(q) ? q : [q] }])

test('pendingQuestion says what the card may answer by itself', () => {
  const choice = t('a', { status: 'waiting', messages: [askMsg('m', { question: 'Which database?', options: [{ label: 'Postgres', description: 'Default' }, { label: 'SQLite' }] })] })
  assert.deepEqual(pendingQuestion(choice), {
    messageId: 'm', partIndex: 0, text: 'Which database?', freeText: false, placeholder: '', inline: true,
    options: [{ label: 'Postgres', description: 'Default' }, { label: 'SQLite', description: '' }],
  })
  const typed = t('b', { messages: [askMsg('m', { question: 'Name it', options: [], freeText: true, placeholder: 'my-app' })] })
  assert.equal(pendingQuestion(typed).inline, true)
  assert.equal(pendingQuestion(typed).placeholder, 'my-app')
  const other = t('c', { messages: [askMsg('m', { question: 'Which?', options: [{ label: 'A' }], freeText: true })] })
  assert.equal(pendingQuestion(other).freeText, true)
})

test('pendingQuestion leaves hard questions to the chat', () => {
  const inline = q => pendingQuestion(t('x', { messages: [askMsg('m', q)] })).inline
  assert.equal(inline({ question: 'Pick any', options: [{ label: 'A' }, { label: 'B' }], multiSelect: true }), false)
  assert.equal(inline({ question: 'Token?', options: [], freeText: true, secret: true }), false)
  assert.equal(inline({ question: 'How many?', options: [], freeText: true, format: 'integer' }), false)
  assert.equal(inline({ question: 'Too many', options: [1, 2, 3, 4, 5].map(n => ({ label: String(n) })) }), false)
  assert.equal(inline({ question: 'Nothing to pick', options: [] }), false)
  assert.equal(pendingQuestion(t('y', { messages: [askMsg('m', [{ question: 'a', options: [{ label: 'A' }] }, { question: 'b', options: [{ label: 'B' }] }])] })).inline, false)
})

test('pendingQuestion ignores answered questions and plain chats', () => {
  assert.equal(pendingQuestion(t('a', { messages: [askMsg('m', { question: 'Q', options: [{ label: 'A' }] }, 'answered')] })), null)
  assert.equal(pendingQuestion(t('b')), null)
  assert.equal(pendingQuestion(t('c', { messages: [agentMsg('m', [{ type: 'approval', state: 'pending', command: 'ls' }])] })), null)
})

test('Last used skips running and completed chats', () => {
  const list = [
    t('a', { updatedAt: 10, status: 'working' }), t('b', { updatedAt: 90, status: 'running' }), t('c', { updatedAt: 80, status: 'waiting' }),
    t('d', { updatedAt: 70, status: 'done' }), t('e', { updatedAt: 60, status: 'working' }), t('f', { updatedAt: 50, status: 'error' }),
    t('g', { updatedAt: 40, status: 'working' }), t('h', { updatedAt: 30, status: 'queued' }),
  ]
  const cols = buildBoard({ threads: list })
  assert.equal(cols[4].key, 'status:recent')
  assert.equal(cols[4].title, 'Last used')
  assert.equal(RECENT_COUNT, 5)
  assert.deepEqual(cols[4].cards.map(c => c.thread.id), ['e', 'g', 'a'])
  assert.equal(cols.flatMap(c => c.cards).length, list.length)
  assert.ok(cols.find(c => c.status === 'waiting').cards.some(c => c.thread.id === 'c'))
  assert.ok(cols.find(c => c.status === 'done').cards.some(c => c.thread.id === 'd'))
})

test('Last used is left out when everything is settled, and only exists in the Status view', () => {
  const settled = buildBoard({ threads: [t('a', { status: 'done' })] })
  assert.deepEqual(settled.map(c => c.key), ['status:done'])
  const byProject = buildBoard({ threads: [t('a')], groupBy: 'project' })
  assert.ok(byProject.every(c => c.status !== 'recent'))
  const byAgent = buildBoard({ threads: [t('a')], groupBy: 'agent' })
  assert.ok(byAgent.every(c => c.status !== 'recent'))
  assert.deepEqual(STATUS_GROUPS.map(g => g.key), ['finished', 'running', 'waiting', 'queued', 'error', 'recent', 'working', 'done'])
})

test('hidden groups stay in the result, flagged, so the menu can bring them back', () => {
  const list = [t('a', { status: 'working' }), t('b', { status: 'running' })]
  const cols = buildBoard({ threads: list, hiddenGroups: ['status:working', 'status:recent'] })
  assert.deepEqual(cols.map(c => [c.key, c.hidden]), [['status:running', false], ['status:recent', true], ['status:working', true]])
  const agents = buildBoard({ threads: list, groupBy: 'agent', hiddenGroups: ['agent:claude'] })
  assert.equal(agents[0].hidden, true)
  assert.ok(buildBoard({ threads: list }).every(c => c.hidden === false))
})

test('running leads every sort, even ahead of pins, and never appears in Last used', () => {
  const threads = [t('a'), t('z', { status: 'running' })]
  for (const groupBy of ['status', 'agent', 'project']) {
    for (const sort of ['title', 'recent', 'urgency']) {
      const cols = buildBoard({ threads, groupBy, sort, pinned: ['a'] })
      assert.equal(cols[0].cards[0].thread.id, 'z')
      assert.equal(cols.flatMap(c => c.cards).filter(c => c.thread.id === 'z').length, 1)
    }
  }
})

test('filters count unique chats and prefer the original group', () => {
  const cols = buildBoard({ threads: [t('a'), t('b', { status: 'waiting' })] })
  const { counts, shown } = filterCards(cols, ['b'], 'pinned')
  assert.deepEqual(counts.map(c => c[2]), [2, 0, 0, 1, 0, 0, 1, 1])
  assert.deepEqual(shown.map(c => c.status), ['waiting'])
  assert.equal(filterCards(cols, [], 'running').shown.length, 0)
})

test('unread successful turns lead until seen, without duplicating Last used', () => {
  const result = t('result', { seen: false, messages: [{ role: 'agent', outcome: 'done' }] })
  const threads = [t('busy', { status: 'running' }), result]
  const cols = buildBoard({ threads })
  assert.deepEqual(cols.map(c => c.status), ['finished', 'running'])
  assert.deepEqual(filterCards(cols, [], 'finished').shown.map(c => c.status), ['finished'])
  for (const groupBy of ['agent', 'project']) {
    assert.equal(buildBoard({ threads, groupBy, pinned: ['busy'] })[0].cards[0].thread.id, 'result')
  }
  assert.equal(boardStatus({ ...result, seen: true }), 'working')
  assert.equal(boardStatus({ ...result, status: 'running' }), 'running')
  assert.equal(boardStatus({ ...result, messages: [{ role: 'agent', outcome: 'stopped' }] }), 'working')
  assert.equal(boardStatus(t('empty', { seen: false })), 'working')
})

test('same-named projects get distinct short labels', () => {
  const labels = projectLabels(['/work/a/app', '/work/b/app', '/work/site'])
  assert.deepEqual([...labels.values()], ['a/app', 'b/app', 'site'])
})

test('Last used takes five distinct idle cards and Focus leaves only actionable work', () => {
  const threads = Array.from({ length: 7 }, (_, i) => t(String(i), { updatedAt: i }))
  threads.push(t('failure', { status: 'error' }), t('active', { status: 'running' }))
  const cols = buildBoard({ threads })
  assert.equal(cols.find(c => c.status === 'recent').cards.length, 5)
  assert.equal(cols.find(c => c.status === 'working').cards.length, 2)
  assert.equal(new Set(cols.flatMap(c => c.cards.map(card => card.thread.id))).size, 9)
  assert.deepEqual(filterCards(cols, [], 'focus').shown.map(c => c.status), ['running', 'error'])
})

test('turn details use successful writes only and skip background compaction', () => {
  const edit = { type: 'tool', target: 'x.js', tool: 'edit', status: 'ok', diff: [{ kind: 'add' }, { kind: 'del' }] }
  const details = turnDetails(t('x', { messages: [
    { role: 'user', createdAt: 123, parts: [{ type: 'text', text: 'Start' }] },
    { role: 'agent', elapsedMs: 456, parts: [edit, edit, { ...edit, status: 'error' }, { ...edit, tool: 'read' }] },
    { role: 'agent', idle: true, parts: [] },
  ] }))
  assert.deepEqual(details, { files: ['x.js'], added: 2, removed: 2, start: 123, elapsed: 456, preview: 'You · Start' })
  assert.equal(duration(3723000), '1:02:03')
  assert.equal(duration(-1000), '00:00')
})

test('status notices stay brief, expire and open the correct chat for actionable events', () => {
  const thread = t('id', { title: 'Mission Control\n' + 'x'.repeat(60) })
  const opened = []
  for (const [status, timeout] of [['waiting', 5000], ['error', 4000], ['finished', 2500]]) {
    const toast = statusToast(thread, status, id => opened.push(id))
    assert.equal(toast.timeout, timeout)
    assert.equal(toast.kind, 'info')
    assert.equal(toast.title, "alpha · " + ({ waiting: "Needs you", error: "Failed", finished: "Finished" })[status])
    assert.match(toast.body, /^Mission Control x+…$/)
    assert.equal(toast.body.length, 48)
    if (status === 'finished') assert.equal(toast.action, undefined)
    else toast.action.run()
  }
  assert.deepEqual(opened, ['id', 'id'])
})

test('a chat opens centered on the other display, with a local fallback', async () => {
  const current = { position: { x: 0, y: 0 } }
  const left = { position: { x: -2560, y: 0 }, scaleFactor: 2,
    workArea: { position: { x: -2560, y: 40 }, size: { width: 2560, height: 1400 } } }
  assert.equal(otherDisplay(current, [current]), null)
  const calls = []
  const windows = { openChatWindow: (id, place) => calls.push([id, place]) }
  const mango = {
    stores: { byId: () => windows, threads: { isBusyChat: id => id === 'busy' } },
    backend: { call: cmd => cmd.endsWith('current_monitor') ? current : [current, left] },
    chat: { show: id => calls.push(id) }, log: { warn() {} },
  }
  await openChat(mango, 'a', true)
  await openChat(mango, 'busy', true)
  await openChat({ chat: mango.chat, get stores() { throw Error('unexpected lookup') } }, 'here', false)
  const oneScreen = { ...mango, backend: { call: cmd => cmd.endsWith('current_monitor') ? current : [current] } }
  await openChat(oneScreen, 'single', true)
  windows.openChatWindow = async () => { throw Error('busy') }
  await openChat(mango, 'fallback', true)
  assert.deepEqual(calls, [['a', { x: -1080, y: 20, width: 880, height: 700 }], 'busy', 'here', 'single', 'fallback'])
})

test('running chats stay in start order across updates, pins and new runs', () => {
  const running = (id, start) => t(id, { status: 'running', messages: [{ role: 'agent', createdAt: start }] })
  const a = running('z', 10), b = running('a', 20), c = running('b', 30)
  const order = (sort, starts) => statusBoard({ threads: [c, b, a], pinned: ['a'], sort, starts })[0].cards.map(x => x.thread.id)
  for (const sort of ['recent', 'title', 'urgency']) {
    b.updatedAt += 100
    assert.deepEqual(order(sort), ['z', 'a', 'b'])
  }
  const starts = new Map([['z', 10]])
  a.messages.push({ role: 'agent', createdAt: 40 })
  assert.deepEqual(order('recent', starts), ['z', 'a', 'b'])
  starts.set('z', 50)
  assert.deepEqual(order('recent', starts), ['a', 'b', 'z'])
})

test('bulk edit permissions only switch Ask and Accept edits in active parent chats', () => {
  const changes = []
  const store = { setMode: (...args) => changes.push(args) }
  const chats = ['ask', 'edits', 'plan', 'auto', undefined].map(mode => t(mode, { mode }))
  chats.push(t('child', { parentId: 'ask', mode: 'ask' }), t('old', { archived: true, mode: 'edits' }))
  applyEditMode(store, chats, true)
  applyEditMode(store, chats, false)
  assert.deepEqual(changes, [['ask', 'edits'], ['edits', 'ask']])
})

test('only show reported progress from a completed plan update in the current turn', () => {
  const part = { type: 'tool', label: 'Updated plan', status: 'ok', summary: '3/7' }
  const thread = { messages: [{ parts: [part] }] }
  assert.equal(planProgress(thread), '3/7')
  part.summary = '3/7 files'
  assert.equal(planProgress(thread), '')
  part.summary = '3/7'
  thread.messages.push({ role: 'user', parts: [] })
  assert.equal(planProgress(thread), '')
})

test('dragging moves cards in either direction and ignores missing ids', () => {
  const ids = ['a', 'b', 'c']
  assert.deepEqual(reorder(ids, 'c', 'a'), ['c', 'a', 'b'])
  assert.deepEqual(reorder(ids, 'a', 'c'), ['b', 'c', 'a'])
  assert.equal(reorder(ids, 'gone', 'b'), ids)
  assert.deepEqual(ids, ['a', 'b', 'c'])
})

test('project counts treat a pending approval as waiting even while the agent runs', () => {
  const thread = t('a', { status: 'running', messages: [{ parts: [{ type: 'approval', state: 'pending' }] }] })
  assert.equal(tally([thread]).waiting, 1)
  assert.equal(tally([thread]).running, 0)
})

test('live usage adds the latest snapshot once and keeps unpriced tokens separate', () => {
  const thread = t('a', { messages: [agentMsg('1', [], { input: 20, output: 5, costUsd: 687.52 })] })
  assert.deepEqual(usageOf(thread, { input: 80, output: 10 }), { tokens: 115, costUsd: 687.52 })
  const final = { input: 100, output: 25, costUsd: 0.25 }
  assert.deepEqual(usageOf(thread, final), { tokens: 150, costUsd: 687.77 })
  thread.messages.push(agentMsg('2', [], final))
  assert.deepEqual(usageOf(thread), { tokens: 150, costUsd: 687.77 })
})
