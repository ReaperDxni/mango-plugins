import test from 'node:test'
import assert from 'node:assert/strict'
import { activate } from './main.js'

// Exercise the actual menu callbacks without a DOM or a running Mango instance.
function board(state, projects = ['/a', '/b']) {
  const noop = () => {}
  const registry = { register: noop }
  let component, menu, agentEvent
  const warnings = []
  activate({
    vue: {
      defineComponent: x => x, ref: value => ({ value }), computed: get => ({ get value() { return get() } }),
      h: (type, props, children) => ({ type, props, children }), onMounted: noop, onUnmounted: noop,
    },
    settings: { get: key => key === 'showUsage', onChange: noop }, theme: { addStyles: noop },
    storage: { get: key => state[key], set: (key, value) => { state[key] = structuredClone(value) } },
    workspace: { openProjects: () => projects }, stores: { threads: state.store ?? {}, byId: () => undefined },
    commands: registry, shortcuts: registry, onDispose: noop, onBeforeClose: noop,
    chat: { get: id => state.threads?.find(t => t.id === id), list: () => state.threads ?? [], onAgentEvent: fn => { agentEvent = fn }, slashCommands: registry, onStatusChange: noop, onTurnEnd: noop },
    ui: {
      components: {}, tabs: { register: tab => { component = tab.view.component } },
      navItems: registry, statusItems: registry, contextMenu: (_, items) => { menu = items },
      prompt: async () => state.name, confirm: async () => state.confirm, toast: note => warnings.push(note),
    },
  })
  const render = component.setup()
  function* walk(node) {
    if (!node || typeof node !== 'object') return
    yield node
    if (Array.isArray(node.children)) for (const child of node.children) yield* walk(child)
  }
  const find = match => [...walk(render())].find(match)
  const click = label => find(n => n.children === label).props.onClick({ stopPropagation: noop })
  const select = label => {
    click('Views ▾')
    return menu.find(item => item.label === label).onSelect()
  }
  const query = () => find(n => n.props?.class === 'mc-search').props
  return { select, click, query, warnings, menu: () => menu, find, agentEvent }
}

test('saved filters restore a specific project and search without changing sensitive settings', async () => {
  const state = { name: '  Work  ', view: { hiddenProjects: ['/b'], editsForNew: true, notifications: false } }
  const first = board(state)
  first.query().onInput({ target: { value: 'feature' } })
  await first.select('Save current view…')
  assert.equal(state.view.query, '')
  assert.equal(state.view.savedViews[0].name, 'Work')
  assert.ok(!('editsForNew' in state.view.savedViews[0]))
  Object.assign(state.view, { hiddenProjects: [], editsForNew: false, notifications: true })
  const second = board(state, ['/a','/b','/c'])
  await second.select('Work')
  assert.deepEqual(state.view.hiddenProjects, ['/b','/c'])
  assert.equal(second.query().value, 'feature')
  assert.equal(state.view.editsForNew, false)
  assert.equal(state.view.notifications, true)
  const third = board(state, ['/b'])
  await third.select('Work')
  assert.equal(third.warnings.length, 1)
  assert.equal(third.query().value, '')
})

test('all-project views include new projects and require confirmation to overwrite or delete', async () => {
  const state = { name: 'Everything' }
  const first = board(state)
  await first.select('Save current view…')
  state.name = 'everything'
  await first.select('Save current view…')
  assert.deepEqual(state.view.savedViews.map(v => v.name), ['Everything'])
  state.confirm = true
  await first.select('Save current view…')
  assert.deepEqual(state.view.savedViews.map(v => v.name), ['everything'])
  const second = board(state, ['/a','/b','/c'])
  await second.select('everything')
  assert.deepEqual(state.view.hiddenProjects, [])
  second.click('Display ▾')
  second.click('Board')
  second.click('Delete saved view…')
  state.confirm = false
  await second.menu()[0].onSelect()
  assert.equal(state.view.savedViews.length, 1)
  state.confirm = true
  await second.menu()[0].onSelect()
  assert.deepEqual(state.view.savedViews, [])
})

test('header replaces live usage snapshots and counts the final reply once', () => {
  const thread = { id: 'one', title: 'Test', projectPath: '/a', status: 'running', agent: 'codex', messages: [] }
  const b = board({ threads: [thread] })
  const summary = () => b.find(n => n.props?.class === 'mc-sum').children
  b.agentEvent('one', { type: 'usage', usage: { input: 10 } })
  assert.match(summary(), /10 tokens/)
  const usage = { input: 15, output: 5, costUsd: 2 }
  b.agentEvent('one', { type: 'usage', usage })
  const snapshot = summary()
  assert.match(snapshot, /\$2.00 reported · 20 tokens/)
  b.agentEvent('one', { type: 'turn-end' })
  thread.messages.push({ role: 'agent', usage, parts: [] })
  assert.equal(summary(), snapshot)
})

test('card notes survive a reload and can be cancelled or cleared', async () => {
  const state = {
    threads: [{ id: 'one', title: 'Test', projectPath: '/a', status: 'running', agent: 'codex', messages: [] }],
    name: 'Check the release',
  }
  const b = board(state)
  b.find(n => n.props?.class === 'mc-more').props.onClick({ preventDefault() {}, stopPropagation() {} })
  await b.menu().find(item => item.label === 'Add board note…').onSelect()
  assert.equal(state.notes.one, state.name)
  const next = board(state)
  state.name = null
  const edit = () => next.find(n => n.props?.class === 'mc-note').props.onClick({ stopPropagation() {} })
  await edit()
  assert.equal(state.notes.one, 'Check the release')
  state.name = ''
  await edit()
  assert.deepEqual(state.notes, {})
})

test('card menus use icons and settle or restore through the Mango store', () => {
  const thread = { id: 'one', title: 'Test', projectPath: '/a', status: 'working', agent: 'codex', messages: [] }
  const calls = []
  const b = board({
    threads: [thread], view: { collapsed: [], projectsBar: true },
    store: { setStatus: (id, status) => { calls.push([id, status]); thread.status = status } },
  })
  const menu = () => {
    b.find(n => n.props?.class === 'mc-more').props.onClick({ preventDefault() {}, stopPropagation() {} })
    assert.ok(b.menu().every(item => item.icon))
    return b.menu()
  }
  menu().find(item => item.label === 'Settle').onSelect()
  assert.ok(b.find(n => n.children === 'Settled'))
  menu().find(item => item.label === 'Mark working').onSelect()
  assert.deepEqual(calls, [['one', 'done'], ['one', 'working']])
  const stale = menu().find(item => item.label === 'Settle')
  for (const status of ['running', 'waiting', 'queued']) {
    thread.status = status
    stale.onSelect()
    assert.ok(!menu().some(item => item.label === 'Settle'))
  }
  assert.equal(calls.length, 2)
  menu().find(item => item.label === 'Permission mode…').onSelect()
  assert.ok(b.menu().every(item => item.icon))
})

test('bulk settle confirms and only changes eligible local chats', async () => {
  const calls = []
  const state = {
    confirm: false,
    threads: ['working', 'error', 'running'].map(status => ({
      id: status, title: status, projectPath: '/a', status, agent: 'codex', messages: [],
    })),
    store: { setStatus: (id, status) => calls.push([id, status]) },
  }
  const b = board(state)
  for (const t of state.threads) {
    b.find(n => n.props?.['data-status'] === t.status && n.props.role === 'button').props.onClick({ ctrlKey: true })
  }
  b.click('Settle 2')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls.length, 0)
  state.confirm = true
  b.click('Settle 2')
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(calls.sort(), [['error', 'done'], ['working', 'done']])
})
