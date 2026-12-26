import test from 'node:test'
import assert from 'node:assert/strict'
import { activate } from './main.js'

// Exercise the actual menu callbacks without a DOM or a running Mango instance.
function board(state, projects = ['/a', '/b']) {
  const noop = () => {}
  const registry = { register: noop }
  const views = new Map(), opened = [], tabs = new Map()
  let summary, menu, agentEvent, statusEvent, endEvent
  const warnings = []
  activate({
    vue: {
      defineComponent: x => x, ref: value => ({ value }), computed: get => ({ get value() { return get() } }),
      h: (type, props, children) => ({ type, props, children }), onMounted: noop, onUnmounted: noop,
    },
    settings: { get: key => key === 'showUsage', onChange: noop }, theme: { addStyles: noop },
    storage: { get: key => state[key], set: (key, value) => { state[key] = structuredClone(value) } },
    workspace: { activeProject: () => projects[0], openProjects: () => projects }, stores: { workspace:state.workspace, threads: state.store ?? {}, byId: id => id === 'orchestrator' ? state.orchestrator : undefined },
    data: state.data, commands: registry, shortcuts: registry, onDispose: state.onDispose ?? noop, onBeforeClose: noop,
    chat: { get: id => state.threads?.find(t => t.id === id), list: () => state.threads ?? [], onAgentEvent: fn => { agentEvent = fn }, slashCommands: registry, onStatusChange: fn => { statusEvent = fn }, onTurnEnd: fn => { endEvent = fn }, send: state.send, show: state.show },
    ui: {
      components: {}, tabs: {
        register: tab => views.set(tab.id,tab),
        open: (id,options) => {
          opened.push({ id,...options })
          // Exercise both host behaviors, focusing a mounted tab and restoring its view.
          if (!state.keepTabs || !tabs.has(options.key)) {
            tabs.set(options.key, views.get(id).view.component.setup({ ctx:options }))
          }
          render = tabs.get(options.key)
        },
      },
      navItems: registry, statusItems: { register: item => { summary = item } }, contextMenu: (_, items) => { menu = items },
      prompt: async () => state.name, confirm: async () => state.confirm, toast: note => warnings.push(note),
    },
  })
  let render = views.get('board').view.component.setup()
  tabs.set('main',render)
  function* walk(node) {
    if (Array.isArray(node)) { for (const child of node) yield* walk(child); return }
    if (!node || typeof node !== 'object' || node.props?.hidden) return
    yield node
    yield* walk(node.children)
  }
  const all = (match, root = render()) => [...walk(root)].filter(match)
  const find = (match, root = render()) => [...walk(root)].find(match)
  const click = label => find(n => n.children === label || (n.type === 'button' && n.props?.['aria-label'] === label)).props.onClick({ stopPropagation: noop })
  const options = () => {
    if (find(n => n.type === 'button' && n.children === 'Board options').props['aria-expanded'] === 'false') click('Board options')
  }
  const select = label => {
    options()
    click('Views ▾')
    return menu.find(item => item.label === label).onSelect()
  }
  const query = () => find(n => n.props?.['aria-label'] === 'Filter chats').props
  const cardAction = (card, label) => {
    const control = find(n => (n.props?.['aria-label'] ?? n.props?.label) === label, card)
    assert.ok(control, label)
    let stopped = false
    control.props.onClick({ preventDefault:noop, stopPropagation() { stopped = true } })
    assert.ok(stopped, label + ' must not bubble to the chat')
    return menu
  }
  return { summary, select, options, click, query, cardAction, warnings, opened, views, tabs, all, menu: () => menu, find, agentEvent, statusEvent, endEvent }
}

test('Mission Control opens from the project bar even without chats', () => {
  const state = { threads: [] }
  const { summary, opened } = board(state)
  assert.equal(summary.location, 'project')
  assert.ok(summary.when?.() ?? true)
  assert.equal(summary.text(), 'Mission Control')
  summary.onClick()
  assert.equal(opened[0].id, 'board')
  state.threads.push({ id: 'one', status: 'running', projectPath: '/a', messages: [] })
  assert.equal(summary.text(), 'Mission Control · 1 running')
})

test('a folded project links to its running missions and keeps the original chat count', async t => {
  const missions = ['North', 'South'].map(id => ({
    id, version: 1, owner: 'main', status: 'paused', events: [], decisions: [], runs: [],
    config: { project: '/b', name: id, roles: [], agent: 'codex', limit: 1 },
    tasks: [{ id, chatId: id, role: 'Lead Developer', kind: 'review', status: 'running', depends: [] }],
  }))
  const b = board({
    view: { groupBy: 'project', collapsed: ['project:/b'] },
    threads: missions.map(m => ({ id: m.id, title: m.id + ' · Lead Developer', status: 'running', projectPath: '/b', messages: [] })),
    onDispose: fn => t.after(fn),
    data: {
      list: async collection => collection === 'missions' ? missions.map(data => ({ id: data.id, data, rev: 1 })) : [],
      get: async () => null,
      write: async ops => ops.map(op => ({ ...op, rev: op.expectedRev + 1 })),
    },
  })
  await new Promise(resolve => setImmediate(resolve))
  const badge = () => b.find(n => n.props?.class === 'mc-action mc-orchestrator')
  const resume = () => b.find(n => typeof n.children === 'function' && n.children() === 'Resume scheduling').props.onClick()
  assert.equal(badge(), undefined)
  const openMission = id => {
    const fold = () => b.find(n => n.props?.key === 'project:/b').children[0].children[0].props.onClick()
    fold()
    const card = b.find(n => n.props?.key === id && n.props.role === 'button')
    const link = b.find(n => n.children === 'Plugin mission',card)
    fold()
    link.props.onClick({stopPropagation(){}})
  }
  openMission('North')
  assert.equal(b.views.get('orchestrator').restore, true)
  assert.deepEqual(b.opened.at(-1), { id:'orchestrator', key:'mission:North', title:'North', state:{ kind:'mission',id:'North' } })
  assert.equal(b.find(n => n.props?.class === 'mc-card-title').children, 'North · Lead Developer')
  assert.ok(!b.find(n => n.children === 'South · Lead Developer'))
  b.click('Team details')
  await resume()
  await b.click('← Mission Control')
  await b.click('← All chats')
  const project = b.find(n => n.props?.key === 'project:/b')
  const header = project.children[0].children
  assert.equal(header.find(n => n.props?.class === 'mc-count').children, '2')
  assert.equal(header.find(n => n.props?.class === 'mc-action mc-orchestrator').children[1], 'Orchestrator running')
  assert.equal(project.children[1], null)
  badge().props.onClick()
  b.click('Team details')
  assert.equal(b.find(n => n.type === 'h2').children, 'North')
  assert.deepEqual(b.opened.at(-1), b.opened[0])
  b.click('Assignments')
  await b.click('← Mission Control')
  b.click('← All chats')
  openMission('South')
  assert.equal(b.opened.at(-1).key, 'mission:South')
  b.click('Team details')
  assert.equal(b.find(n => n.children === 'Orchestrator').props['aria-pressed'], 'true')
  await resume()
  await b.click('← Mission Control')
  await b.click('← All chats')
  assert.equal(badge().children[1], '2 orchestrators running')
  badge().props.onClick({ currentTarget: {} })
  assert.deepEqual(b.menu().map(item => item.label), ['North', 'South'])
  b.menu()[0].onSelect()
  b.click('Team details')
  assert.equal(b.find(n => n.type === 'h2').children, 'North')
  assert.equal(b.find(n => n.children === 'Assignments').props['aria-pressed'], 'true')
  await b.click('Pause scheduling')
  await b.click('← Mission Control')
  await b.click('← All chats')
  assert.equal(badge().props.title, 'Open dashboard · South')
})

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
  second.options()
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
  assert.match(snapshot, /\$2.00 · 20 tokens/)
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
  b.find(n => n.props?.['aria-label'] === 'Chat actions').props.onClick({ preventDefault() {}, stopPropagation() {} })
  b.menu().find(item => item.label === 'More actions…').onSelect()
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
    b.find(n => n.props?.['aria-label'] === 'Chat actions').props.onClick({ preventDefault() {}, stopPropagation() {} })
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
  assert.ok(menu().length <= 9)
  menu().find(item => item.label === 'Agent settings…').onSelect()
  b.menu().find(item => item.label === 'Permission mode…').onSelect()
  assert.ok(b.menu().every(item => item.icon))
})

test('inline chat controls act on their card without opening it', () => {
  const calls = []
  const b = board({
    threads:['one','two'].map(id => ({ id, title:id, projectPath:'/a', status:'working', messages:[] })),
    show:id => calls.push(['show',id]), store:{ setStatus:(...args) => calls.push(args) },
  })
  const card = () => b.find(n => n.props?.role === 'button' && n.props.key === 'two')
  b.cardAction(card(),'Pin')
  b.cardAction(card(),'Unpin')
  b.cardAction(card(),'Chat actions')
  assert.ok(b.menu().some(item => item.label === 'Settle'))
  b.cardAction(card(),'Settle')
  assert.deepEqual(calls,[['two','done']])
  card().props.onClick({})
  assert.deepEqual(calls,[['two','done'],['show','two']])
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

test('live Codex API estimate changes with tokens, and a final reported cost supersedes it', () => {
  const thread = { id: 'one', title: 'Run', projectPath: '/a', status: 'running', agent: 'codex', model: 'gpt-6.3-astra', messages: [] }
  const b = board({ threads: [thread] })
  const summary = () => b.find(n => n.props?.class === 'mc-sum').children
  b.agentEvent('one', { type:'usage',usage:{ input: 1000000 } })
  assert.equal(summary(), '≈ $8.00 · 1M tokens')
  assert.ok(b.find(n => n.props?.class === 'mc-meta' && n.children === summary()))
  b.agentEvent('one', { type:'usage',usage:{ input: 1000000, output: 10000 } })
  assert.equal(summary(), '≈ $8.40 · 1M tokens')
  assert.match(b.find(n => n.props?.class === 'mc-sum').props.title, /≈ \$8\.40 API estimate/)
  b.agentEvent('one', { type:'turn-end' })
  thread.messages.push({role:'agent',parts:[],usage:{input:1000000,output:10000,costUsd:1.75}})
  assert.doesNotMatch(summary(), /≈/)
  assert.match(summary(), /\$1.75 · 1M tokens/)
})

test('completion rules can tag matching chats while notifications are off', () => {
  const thread = { id:'one',title:'Review app',projectPath:'/a',status:'working',messages:[{role:'agent',outcome:'done'}] }
  const rule = {id:'r',enabled:true,trigger:'finished',project:'/a',operation:'tag',tag:'QA',minutes:0}
  const state = {threads:[thread],view:{notifications:false},rules:[rule,{...rule,id:'other',project:'/b',tag:'Wrong'}]}
  const b = board(state)
  b.endEvent('one',true)
  b.endEvent('one',true)
  assert.deepEqual(state.organizer.one.tags,['QA'])
  assert.deepEqual(b.warnings,[])
})

test('queued tasks wait for success and cancel the remaining sequence after failure', async () => {
  const thread = {id:'one',title:'Queue',agent:'codex',projectPath:'/a',status:'working',messages:[]}
  const calls = []
  let finish
  const b = board({threads:[thread],send:async (_,text)=>{
    calls.push(text)
    const outcome = await new Promise(resolve => { finish = resolve })
    thread.messages.push({role:'agent',parts:[],outcome})
  }})
  b.find(n=>n.props?.['aria-label']==='Chat actions').props.onClick({preventDefault(){},stopPropagation(){}})
  b.menu().find(item=>item.label==='Tasks & templates…').onSelect()
  b.menu().find(item=>item.label==='Task queue…').onSelect()
  b.find(n=>n.type==='textarea').props.onInput({target:{ value:'first\n---\nsecond\n---\nthird' }})
  b.click('Start 3 tasks')
  assert.deepEqual(calls,['first'])
  finish('done')
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(calls,['first','second'])
  finish('error')
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(calls,['first','second'])
  assert.equal(b.warnings[0].title,'Queue stopped')
})

test('deep search can be enabled on first use and does not search private thinking', () => {
  const thread = {id:'one',title:'Demo',agent:'codex',status:'working',projectPath:'/a',
    messages:[{role:'agent',parts:[{type:'text',text:'nested match'},{type:'thinking',text:'hidden thought'}]}]}
  const state = {threads:[thread]}
  const b = board(state)
  b.options()
  b.click('Display ▾')
  b.click('Board')
  const toggle = b.find(n => n.type==='label' && n.children[0]==='Search messages and filenames across windows')
  toggle.children[1].props.onChange({target:{checked:true}})
  assert.equal(state.view.deep,true)
  b.query().onInput({target:{value:'nested'}})
  assert.ok(b.find(n=>n.props?.class==='mc-card-title'))
  b.query().onInput({target:{value:'hidden thought'}})
  assert.equal(b.find(n=>n.props?.class==='mc-card-title'),undefined)
})

test('card tags stay compact, searchable and editable across topic changes and reloads', () => {
  const thread = {id:'one',title:'Work',projectPath:'/a',status:'running',messages:[
    {role:'user',parts:[{type:'text',text:'Change the shader'}]},
  ]}
  const state = {threads:[thread],organizer:{one:{tags:['QA','Playtest']}}}
  const b = board(state)
  const tag = () => b.find(n => n.props?.class === 'mc-tag')
  const more = () => b.find(n => n.props?.class === 'mc-tag mc-more-tags')
  assert.equal(tag().children,'QA')
  assert.equal(more().children,'+2')
  assert.equal(more().props.title,'Playtest · Shaders')
  b.query().onInput({target:{value:'Shaders'}})
  assert.ok(tag())
  thread.messages[0].parts[0].text = 'Switch to Multiplayer'
  assert.equal(tag(),undefined)
  b.query().onInput({target:{value:''}})
  assert.equal(more().props.title,'Playtest · Multiplayer')
  more().props.onClick({stopPropagation(){}})
  b.find(n=>n.props?.['aria-label']==='Remove Multiplayer').props.onClick()
  b.find(n=>n.props?.['aria-label']==='Add tag').props.onInput({target:{value:'Custom, qa'}})
  b.click('Save')
  assert.deepEqual(state.organizer.one.tags,['QA','Playtest','Custom'])
  assert.equal(state.organizer.one.autoTags,false)
  const next = board(state)
  assert.equal(next.find(n=>n.props?.class==='mc-tag mc-more-tags').props.title,'Playtest · Custom')
})

test('auto tags can be disabled globally without losing manual labels', () => {
  const state = {threads:[{id:'one',title:'Unity',projectPath:'/a',status:'running',messages:[]}],
    organizer:{one:{tags:['Custom']}}}
  const b = board(state)
  const extra = () => b.find(n=>n.props?.class==='mc-tag mc-more-tags')
  assert.equal(extra().props.title,'Unity')
  b.options()
  b.click('Display ▾')
  const toggle = () => b.find(n=>n.type==='label' && n.children[0]==='Auto-detect tags').children[1].props
  toggle().onChange({target:{checked:false}})
  assert.equal(extra(),undefined)
  assert.equal(b.find(n=>n.props?.class==='mc-tag').children,'Custom')
  toggle().onChange({target:{checked:true}})
  assert.equal(extra().props.title,'Unity')
})

test('compact header keeps exact costs, token and project counts available on hover', () => {
  const thread = { id:'one', title:'Chat', projectPath:'/a', status:'running', agent:'claude', messages:[] }
  const b = board({threads:[thread]})
  b.agentEvent('one',{type:'usage',usage:{input:1234000,costUsd:149.16639}})
  const sum = b.find(n=>n.props?.class==='mc-sum')
  assert.equal(sum.children,'$149.17 · 1.2M tokens')
  assert.match(sum.props.title,/2 projects · \$149.16639 reported/)
  assert.ok(sum.props.title.includes((1234000).toLocaleString()))
  assert.equal(sum.props['aria-expanded'],'false')
  sum.props.onClick()
  const expanded = b.find(n=>n.props?.class==='mc-sum')
  assert.equal(expanded.props['aria-expanded'],'true')
  assert.ok(b.find(n=>n.props?.class==='mc-breakdown'))
  b.click('Filters')
  assert.ok(b.find(n=>n.props?.class==='mc-chevron'))
  assert.equal(b.find(n=>n.props?.class==='mc-sum').props['aria-expanded'],'false')
  assert.ok(!b.find(n=>n.props?.class==='mc-breakdown'))
})

test('top bar omits Tools, Commands and Fullscreen in board, dashboard and privacy views', () => {
  const b = board({})
  const compact = view => {
    assert.ok(view.find(n => n.props?.class === 'mc-top'))
    assert.equal(view.find(n => n.type === 'button' && ['Tools ▾','Commands','Fullscreen'].includes(n.children)), undefined)
  }
  compact(b)
  b.options()
  b.click('Dashboard')
  assert.ok(b.find(n => n.children === 'Exit dashboard'))
  compact(b)
  b.click('Exit dashboard')
  compact(board({view:{privacy:true}}))
})

test('Board options exposes sorting and closes when Filters opens', () => {
  const state = {}
  const b = board(state)
  const check = (name,expanded) => {
    const button = b.find(n => n.type === 'button' && n.children === name)
    assert.equal(button.props['aria-expanded'],String(expanded))
    assert.equal(!!b.find(n => n.props?.role === 'group' && n.props['aria-label'] === name),expanded)
  }
  check('Board options',false)
  check('Filters',false)
  b.click('Board options')
  check('Board options',true)
  b.click('Sort ▾')
  b.menu().find(item => item.label === 'Title').onSelect()
  assert.equal(state.view.sort,'title')
  b.click('Filters')
  check('Board options',false)
  check('Filters',true)
  b.click('Filters')
  check('Filters',false)
})

test('keyboard search focuses the first match and Escape restores chats on desktop and phone', () => {
  for (const phoneLayout of [false,true]) {
    const b = board({
      view:{ phoneLayout }, show:assert.fail,
      threads:['Alpha','Beta'].map(id => ({ id, title:id, projectPath:'/a', status:'running', messages:[] })),
    })
    // Resolve the board's descendant class selectors against the rendered controls.
    const hasClass = (node,name) => [node.props?.class].flat().join(' ').split(' ').includes(name)
    const press = (key, inSearch = false) => {
      const root = b.find(n => n.props?.tabindex === -1 && n.props.onKeydown)
      const lookup = selector => selector.split(' ').reduce((parent,part) =>
        parent && b.find(n => hasClass(n,part.slice(1)),parent),root)
      const input = b.find(n => n.props?.['aria-label'] === 'Filter chats',root)
      let focused
      root.props.onKeydown({
        key, preventDefault() {}, stopPropagation() {},
        target:{
          matches:selector => inSearch && (selector.split(',').includes('input') || lookup(selector) === input),
          classList:{ contains:name => inSearch && hasClass(input,name) },
        },
        currentTarget:{ querySelector:selector => ({ focus() { focused = lookup(selector) } }) },
      })
      return focused
    }
    assert.equal(press('/').props['aria-label'],'Filter chats')
    b.query().onInput({ target:{ value:'Beta' } })
    assert.equal(press('Enter',true).props.key,'Beta')
    press('Escape',true)
    assert.equal(b.query().value,'')
    assert.ok(b.find(n => n.props?.role === 'button' && n.props.key === 'Alpha'))
  }
})

test('opening Display from the palette dismisses the filter panel', () => {
  const b = board({threads:[]})
  b.click('Filters')
  b.find(n => n.props?.tabindex === -1 && n.props.onKeydown).props.onKeydown({
    ctrlKey:true,key:'k', target:{matches:()=>false,focus(){}},preventDefault(){},stopPropagation(){},
  })
  b.click('Display settings')
  assert.equal(b.find(n => n.children === 'Filters').props['aria-expanded'],'false')
  assert.ok(b.find(n => n.props?.role === 'region' && n.props['aria-label'] === 'Display settings'))
})

test('Ctrl+K retains board actions after removing the toolbar buttons', () => {
  const b = board({threads:[{id:'one',title:'Work',projectPath:'/a',status:'error',
    messages:[{role:'user',parts:[{type:'text',text:'Continue'}]}]}]})
  b.find(n => n.props?.tabindex === -1 && n.props.onKeydown).props.onKeydown({
    ctrlKey:true,key:'k', target:{matches:()=>false,focus(){}},preventDefault(){},stopPropagation(){},
  })
  for (const name of ['Templates','Automations','Health & windows','Save workspace profile…','Retry all failed…']) {
    assert.ok(b.find(n=>n.props?.role==='option' && n.children===name),name)
  }
  b.click('Automations')
  assert.ok(b.find(n=>n.type==='dialog' && n.props['aria-label']==='Automation rules'))
})

test('chats already running on first render get a topic from earlier requests without a status event', () => {
  const t = { id:'one',projectPath:'/a',status:'running',title:'Next steps',agent:'codex',
    messages:['Improve the player movement','ja','weiter','mach das','okay'].map(text =>
      ({role:'user',parts:[{type:'text',text}]})) }
  const auto = state => board({threads:[t], ...state}).find(n=>n.props?.class==='mc-tag')?.children
  assert.equal(auto({}), 'Gameplay')
  assert.equal(auto({view:{autoTags:false}}),undefined)
  assert.equal(auto({organizer:{one:{autoTags:false}}}),undefined)
  assert.equal(auto({organizer:{one:{tags:['My topic']}}}),'My topic')
  assert.equal(auto({view:{privacy:true}}),undefined)
})

test('phone view works at narrow panel widths without changing the saved desktop grouping', () => {
  const state = {view:{groupBy:'project',projectsBar:true,manual:true},threads:[
    {id:'a',title:'Result',status:'working',projectPath:'/a',seen:false,messages:[{role:'agent',outcome:'done',parts:[]}]},
    {id:'b',title:'Question',status:'waiting',projectPath:'/b',messages:[]},
    {id:'c',title:'Work',status:'running',projectPath:'/a',messages:[]},
  ]}
  const b = board(state)
  const root = () => b.find(n => n.props?.onVnodeMounted && n.props.tabindex === -1)
  const resize = width => root().props.onVnodeMounted({el:{clientWidth:width}})
  const phone = () => root().props.class.includes('mc-phone')
  const toolbar = () => b.find(n=>n.props?.class==='mc-chips mc-toolbar')
  resize(560)
  assert.ok(phone())
  assert.deepEqual(toolbar().children.filter(n=>n?.props?.class==='mc-meter').map(n=>n.props['data-status']),
    ['waiting','running','finished','error'])
  assert.equal(b.find(n=>n.type==='section').props['data-status'],'waiting')
  assert.equal(b.find(n=>n.children==='Board options'),undefined)
  assert.equal(b.find(n=>n.props?.class==='mc-text-btn mc-display'),undefined)
  assert.equal(b.find(n=>n.props?.role==='button' && n.props['data-status']==='waiting').props.draggable,false)
  const running = () => b.find(n=>n.props?.class==='mc-meter' && n.props['data-status']==='running')
  running().props.onClick()
  assert.equal(b.find(n=>n.type==='section').props['data-status'],'running')
  running().props.onClick()
  b.find(n=>n.props?.['aria-label']==='Project').props.onChange({target:{value:'/a'}})
  assert.deepEqual(state.view.hiddenProjects,['/b'])
  b.query().onInput({target:{value:'Work'}})
  assert.equal(b.find(n=>n.props?.class==='mc-card-title').children,'Work')
  resize(561)
  assert.ok(!phone())
  b.options()
  assert.ok(b.find(n=>n.props?.class==='mc-text-btn mc-display'))
  assert.equal(b.query().value,'Work')
  assert.equal(state.view.groupBy,'project')
  assert.equal(state.view.projectsBar,true)
  assert.equal(state.view.manual,true)
})

test('phone view can be enabled on desktop and exited from the reduced settings', () => {
  const state = {threads:[{id:'one',title:'Testing',projectPath:'/a',status:'running',messages:[]}]}
  const b = board(state)
  b.options()
  b.click('Display ▾')
  b.click('Board')
  b.click('Phone view')
  assert.equal(state.view.phoneLayout,true)
  const reloaded = board(state)
  reloaded.find(n=>n.props?.['aria-label']==='Filters and display').props.onClick()
  assert.ok(reloaded.find(n=>n.type==='dialog'))
  assert.ok(reloaded.find(n=>n.type==='label' && n.children[0]==='Show tags'))
  assert.equal(reloaded.find(n=>n.children==='Permissions'),undefined)
  reloaded.click('Exit phone view')
  assert.equal(state.view.phoneLayout,false)
  reloaded.options()
  assert.ok(reloaded.find(n=>n.props?.class==='mc-text-btn mc-display'))
})

test('phone actions and approvals target the selected card without opening desktop menus', () => {
  const decisions = []
  const thread = {id:'one',title:'Build',projectPath:'/a',status:'running',messages:[
    {role:'agent',id:'msg',parts:[{type:'approval',id:'ap',state:'pending',title:'Build',command:'x'.repeat(500)}]},
  ]}
  const b = board({threads:[thread],view:{phoneLayout:true},store:{resolveApproval:(...args)=>decisions.push(args)}})
  b.find(n=>n.props?.['aria-label']==='Chat actions').props.onClick({preventDefault(){},stopPropagation(){}})
  assert.ok(b.find(n=>n.props?.class==='mc-phone-actions'))
  assert.equal(b.menu(),undefined)
  b.click('Close')
  const allow = b.find(n=>typeof n.children==='function' && n.children()==='Allow')
  allow.props.onClick()
  assert.deepEqual(decisions,[['one','msg',0,true]])
  b.find(n=>n.props?.class==='mc-sum').props.onClick()
  assert.ok(b.find(n=>n.props?.class==='mc-breakdown'))
  assert.equal(b.find(n=>n.type==='table'),undefined)
})

test('the main board has no Missions shortcut', () => {
  const b = board({ threads:[] })
  assert.ok(!b.find(n => n.children === 'Missions' || n.props?.['aria-label'] === 'Missions'))
})

test('provider teams have independent tabs and unavailable tabs never switch to a different team', async t => {
  const thread = (id, title, parentId, status = 'working') => ({
    id, title, parentId, status, projectPath:'/a', agent:'codex', messages:[],
  })
  const threads = [
    thread('a','Plan'), thread('a1','Research','a','running'), thread('a2','Read sources','a1'),
    thread('b','Audit'), thread('b1','Check facts','b','waiting'),
  ]
  const b = board({
    threads, onDispose: fn => t.after(fn),
    data: { list:async () => [], get:async () => null, write:async () => [] },
  })
  await new Promise(resolve => setImmediate(resolve))
  b.click('Provider-managed team')
  assert.equal(b.find(hasClass('mc-insights')),undefined)
  const first = b.opened.at(-1)
  assert.deepEqual(first, { id:'orchestrator', key:'native:a', title:'Plan', state:{ kind:'native', id:'a' } })
  assert.ok(b.find(n => n.props?.class === 'mc-card-title' && n.children === 'Read sources'))
  assert.ok(b.find(n => n.props?.class === 'mc-search'))
  b.click('Team details')
  assert.ok(b.find(n => n.props?.['data-chat'] === 'a2'))
  await b.click('← Mission Control')
  assert.ok(!b.find(n => n.children === 'Check facts' || n.children === 'Pause scheduling'))
  b.click('← All chats')
  b.find(n => n.children === 'Provider-managed team', b.find(n => n.props?.key === 'b' && n.props.role === 'button')).props.onClick({stopPropagation(){}})
  assert.equal(b.opened.at(-1).key,'native:b')
  assert.ok(b.find(n => n.children === 'Check facts'))
  assert.ok(!b.find(n => n.children === 'Research' || n.children === 'Cancel mission'))
  const component = b.views.get('orchestrator').view.component
  const other = component.setup({ ctx:first })
  assert.ok(JSON.stringify(other()).includes('Read sources'))
  b.click('Team details')
  b.click('▾ Hide team · 1')
  assert.ok(!b.find(n => n.children === 'Check facts'))
  assert.ok(JSON.stringify(other()).includes('Read sources'))
  await b.click('← Mission Control')
  threads[3].archived = true
  assert.ok(b.find(n => n.children === 'Dashboard unavailable'))
  assert.ok(!b.find(n => n.children === 'Plan'))
})

test('Mango persona chats open a full Mission Control for exactly one run, including after clearing filters', async t => {
  const chat = (id,title,run,tokens) => ({
    id, title, projectPath:'/b', agent:'codex', status:'working', updatedAt:100,
    team:run && { run, persona:id }, messages:[{ role:'agent', usage:{ input:tokens, output:0 }, parts:[] }],
  })
  const state = {
    organizer:{b:{priority:'High'},a:{priority:'Low'},ordinary:{priority:'High'}},
    threads:[chat('a','Lead','one',10),chat('b','Backend','one',20),chat('c','Frontend',null,30),
      chat('x','Lead','two',80),chat('ordinary','Personal',null,900)],
    orchestrator:{ runs:[
      { id:'one', title:'Build', projectPath:'/b', status:'paused', chats:{ c:'c' } },
      { id:'two', title:'Review', projectPath:'/b', status:'done', chats:{ x:'x' } },
    ] },
    onDispose:fn => t.after(fn),
    data:{ list:async () => [], get:async () => null, write:async () => [] },
  }
  const b = board(state)
  await new Promise(resolve => setImmediate(resolve))
  const card = name => b.find(n => n.props?.class === 'mc-card-title' && n.children === name)
  const count = key => b.find(n => n.props?.class === 'mc-meter' && n.props.key === key).children[1].children
  assert.ok(card('Personal'))
  assert.ok(!card('Lead') && !card('Frontend'))
  assert.equal(count('all'),'5')
  b.find(hasClass('mc-team-launch'), b.find(n => n.props?.key === 'status:mango:one')).props.onClick()
  assert.equal(b.opened.at(-1).key,'mango:one')
  assert.ok(card('Lead') && card('Backend') && card('Frontend') && !card('Personal'))
  assert.equal(count('all'),'3')
  assert.match(b.find(n => n.props?.class === 'mc-sum').props.title,/60 tokens/)
  b.click('Filters')
  const priority = () => b.find(n => n.props?.['aria-label'] === 'Priority').props
  priority().onChange({ target:{ value:'High' } })
  assert.ok(card('Backend') && !card('Lead') && !card('Frontend') && !card('Personal'))
  b.click('Filters')
  b.query().onInput({ target:{ value:'Backend' } })
  assert.ok(card('Backend') && !card('Lead'))
  openSwitcher(b).open('two')
  assert.equal(count('all'),'1')
  assert.equal(b.query().value,'')
  assert.match(b.find(n => n.props?.class === 'mc-sum').props.title,/80 tokens/)
  openSwitcher(b).open('one')
  assert.equal(b.query().value,'Backend')
  b.click('Clear filters')
  assert.equal(b.query().value,'')
  assert.ok(card('Lead') && card('Backend') && card('Frontend') && !card('Personal'))
  b.click('Filters')
  assert.equal(priority().value,'')
  assert.equal(count('all'),'3')
  state.threads.push(chat('new','Reviewer','one',5))
  assert.equal(count('all'),'4')
  assert.ok(card('Reviewer') && !card('Personal'))
  b.options()
  b.click('Project')
  assert.equal(b.find(n=>n.props?.key==='project:/b').children[0].children[3].children,'4')
  assert.ok(!b.find(n => n.props?.key === 'project:/a'))
  b.click('← All chats')
  assert.ok(card('Personal'))
  assert.equal(b.query().value,'')
  assert.ok(b.find(n => n.props?.key === 'status:recent'))
})

function mangoRun(id, title, chats, projectPath = '/b', where = 'here') {
  return {
    id, title, goal:'Ship ' + title, projectPath, chats, status:'running',
    settings:{ where, freshPhases:true, parallel:2, reviewRounds:1, commit:false, mode:'ask' },
    personas:['lead','worker'].map(role => ({ id:role, role, name:role, agent:'codex', model:'test', focus:role, brief:role })),
    phases:[], events:[], checks:0, createdAt:100, updatedAt:200, activeMs:100,
  }
}

async function runBoards(t, runs, threads) {
  const calls = []
  const b = board({
    keepTabs:true, show:id => calls.push(['show',id]),
    threads:threads.map(c => ({ title:c.id, status:'working', agent:'codex', messages:[], projectPath:'/b', ...c })),
    orchestrator:{ runs, current:path => runs.find(r => r.projectPath === path && !r.archived) },
    store:{ setStatus:(...args) => calls.push(args) },
    onDispose:fn => t.after(fn),
    data:{ list:async () => [], get:async () => null, write:async () => [] },
  }, [...new Set(['/a',...runs.map(r => r.projectPath)])])
  await new Promise(resolve => setImmediate(resolve))
  const card = id => b.find(n => n.props?.role === 'button' && n.props.key === id)
  const menu = id => {
    card(id).props.onContextmenu({ preventDefault() {}, stopPropagation() {} })
    return b.menu()
  }
  const openRun = id => {
    openSwitcher(b).open(id)
    assert.deepEqual(b.opened.at(-1), {
      id:'orchestrator', key:'mango:' + id, title:runs.find(r => r.id === id).title, state:{ kind:'mango',id },
    })
  }
  return { ...b, card, menu, calls, openRun }
}

function openSwitcher(b, trigger) {
  const control = name => b.find(hasClass(name)).props
  control('mc-find-runs').onClick({ currentTarget:trigger })
  assert.equal(control('mc-find-runs')['aria-expanded'],'true')
  const rows = () => b.all(hasClass('mc-run-row'))
  return {
    ids:() => rows().map(row => row.props.key),
    open:id => {
      const row = rows().find(row => row.props.key === id)
      assert.ok(row,id)
      b.find(hasClass('mc-run-open'),row).props.onClick()
    },
    close:() => control('mc-find-runs').onClick({}),
    settle:id => {
      const row = rows().find(row => row.props.key === id)
      assert.ok(row,id)
      return b.find(hasClass('mc-run-settle'),row).props
    },
    search:value => control('mc-run-search').onInput({ target:{ value } }),
    filter:value => {
      const select = b.find(hasClass('mc-run-filter'))
      assert.ok(b.find(n => n.type === 'option' && n.props.value === value,select),value)
      select.props.onChange({ target:{ value } })
    },
    favorite:id => {
      const row = rows().find(row => row.props.key === id)
      assert.ok(row,id)
      return b.find(hasClass('mc-run-favorite'),row).props
    },
  }
}

test('the single Orchestrators menu opens chatless archives and highlights the current run', t => {
  const live = ['one','two','three','four','five'].map(id => mangoRun(id,'Build',{}))
  const archived = { ...mangoRun('old','Build',{},'/closed/shop','environment'), archived:true }
  archived.personas[1].name = 'Reviewer'
  const runs = [archived,...live]
  const b = board({ threads:[], orchestrator:{ runs }, onDispose:fn => t.after(fn) })
  assert.equal(b.all(hasClass('mc-team-run')).length,0)
  const ids = live.map(run => run.id)
  assert.equal(b.all(hasClass('mc-team-launch')).length,live.length)
  const menu = openSwitcher(b)
  assert.deepEqual(menu.ids().sort(),[...ids,'old'].sort())
  menu.filter('running')
  assert.deepEqual(menu.ids().sort(),[...ids].sort())
  for (const status of ['paused','done','failed','draft']) {
    menu.filter(status)
    assert.deepEqual(menu.ids(),[])
  }
  menu.filter('active')
  assert.deepEqual(menu.ids().sort(),[...ids].sort())
  menu.search('reVIEWer')
  assert.deepEqual(menu.ids(),[])
  menu.filter('archived')
  assert.deepEqual(menu.ids(),['old'])
  const open = b.find(hasClass('mc-run-open'))
  assert.match(renderedText(open),/Archived.*Read-only.*shop/)
  open.props.onClick()
  assert.deepEqual(b.opened,[{ id:'orchestrator', key:'mango:old', title:'Build', state:{ kind:'mango', id:'old' } }])
  assert.ok(b.find(n => n.children === 'No team chats yet.'))
  assert.deepEqual(openSwitcher(b).ids().sort(),[...ids,'old'].sort())
  const current = b.find(n => hasClass('mc-run-open')(n) && n.props['aria-current'] === 'page')
  assert.match(renderedText(current),/Build/)
  assert.match(renderedText(current),/Archived/)
})

test('favorites pin only the chosen run ID and survive a rename and board remount', t => {
  const runs = [mangoRun('one','Build',{}), mangoRun('two','Build',{})]
  const state = { threads:[], orchestrator:{ runs }, onDispose:fn => t.after(fn) }
  const first = board(state)
  const menu = openSwitcher(first)
  menu.favorite('two').onClick()
  assert.deepEqual(menu.ids(),['two','one'])
  assert.deepEqual(first.opened,[])
  runs[1].title = 'Release'
  runs.push(mangoRun('three','Build',{}))
  const restored = openSwitcher(board(state))
  assert.deepEqual(restored.ids(),['two','one','three'])
  for (const id of restored.ids()) assert.equal(restored.favorite(id)['aria-pressed'],String(id === 'two'))
  restored.favorite('two').onClick()
  assert.equal(openSwitcher(board(state)).favorite('two')['aria-pressed'],'false')
})

test('switcher arrows move focus, Escape returns to the trigger and Enter opens only a matching run', async t => {
  const b = await runBoards(t,[mangoRun('one','Build',{}),mangoRun('two','Test',{})],[])
  let focused
  const trigger = { focus() { focused = trigger } }
  const menu = openSwitcher(b,trigger)
  const input = { matches:selector => selector === 'input', closest:() => null, focus() { focused = input } }
  const buttons = b.all(hasClass('mc-run-open')).map(node => ({
    label:renderedText(node), matches:() => false, focus() { focused = this },
    closest() { return { querySelector:() => this } },
  }))
  const press = (key,target = input) => b.find(hasClass('mc-run-switcher')).props.onKeydown({
    key, target, preventDefault() {}, stopPropagation() {},
    currentTarget:{ querySelectorAll:() => buttons, querySelector:() => input },
  })
  press('ArrowDown')
  assert.match(focused.label,/Build/)
  press('ArrowDown',focused)
  assert.match(focused.label,/Test/)
  press('ArrowUp',focused)
  assert.match(focused.label,/Build/)
  menu.search('absent')
  assert.equal(b.all(hasClass('mc-run-open')).length,0)
  assert.match(renderedText(b.find(hasClass('mc-run-switcher'))),/No matching runs/i)
  press('Enter')
  assert.deepEqual(b.opened,[])
  press('Escape')
  assert.equal(focused,trigger)
  assert.equal(b.find(hasClass('mc-run-switcher')),undefined)
  openSwitcher(b).search('teST')
  press('Enter')
  assert.deepEqual(b.opened.map(tab => tab.key),['mango:two'])
  b.click('← All chats')
  assert.equal(b.find(hasClass('mc-run-switcher')),undefined)
})

test('direct navigation focuses concurrent boards by run ID and preserves All chats search', async t => {
  const runs = [mangoRun('one','Build',{ lead:'alpha' }), mangoRun('two','Build',{ lead:'beta' })]
  const usage = input => [{ role:'agent', usage:{ input, output:0 }, parts:[] }]
  const b = await runBoards(t,runs,[
    { id:'alpha', messages:usage(100) }, { id:'beta', messages:usage(200) }, { id:'personal', messages:usage(300) },
    { id:'sibling', team:{ run:'one', persona:'worker' } }, { id:'child', parentId:'sibling', messages:usage(7) },
  ])
  const search = value => b.query().onInput({ target:{ value } })
  search('personal')
  b.openRun('one')
  assert.equal(b.query().value,'')
  assert.ok(b.card('alpha') && b.card('sibling') && b.card('child'))
  assert.ok(!b.card('personal') && !b.card('beta'))
  assert.match(b.find(n => n.props?.class === 'mc-sum').props.title,/107 tokens/)
  b.menu('alpha').find(x => x.label === 'Settle').onSelect()
  search('sibling')
  b.openRun('two')
  assert.equal(b.query().value,'')
  assert.ok(b.card('beta') && !b.card('alpha') && !b.card('child'))
  b.menu('beta').find(x => x.label === 'Settle').onSelect()
  assert.deepEqual(b.calls,[['alpha','done'],['beta','done']])
  search('beta')
  b.openRun('one')
  assert.equal(b.tabs.size,3)
  assert.equal(b.query().value,'sibling')
  assert.ok(b.card('sibling') && !b.card('alpha'))
  b.openRun('two')
  assert.equal(b.query().value,'beta')
  b.click('← All chats')
  assert.equal(b.query().value,'personal')
  assert.ok(b.card('personal'))
})

test('an empty run opens a full board and cannot fall through to a same-name run after removal', async t => {
  const runs = [mangoRun('empty','Build',{}), mangoRun('other','Build',{ lead:'existing' })]
  const b = await runBoards(t,runs,[{ id:'existing' }])
  b.openRun('empty')
  assert.equal(b.query().value,'')
  assert.ok(b.find(n => typeof n.children === 'string' && /no .*chats/i.test(n.children)))
  assert.ok(!b.card('existing'))
  runs.shift()
  assert.equal(b.find(hasClass('mc-insights')),undefined)
  assert.ok(b.find(n => typeof n.children === 'string' && /unavailable/i.test(n.children)))
  assert.ok(!b.card('existing'))
  b.openRun('other')
  assert.ok(b.card('existing'))
})

test('environment-run cards and their descendants allow inspection without chat mutations', async t => {
  const projectPath = 'env://dev/one/shop'
  const run = mangoRun('remote','Release',{ lead:'lead' },projectPath,'environment')
  const b = await runBoards(t,[run],[{ id:'lead', projectPath }, { id:'sub', projectPath, parentId:'lead' }])
  b.openRun('remote')
  for (const id of ['lead','sub']) {
    const card = b.card(id)
    for (const label of ['Pin','Settle','Select chat','Stop']) {
      assert.ok(!b.find(n => (n.props?.['aria-label'] ?? n.props?.label) === label,card),label)
    }
    const actions = b.cardAction(card,'Chat actions')
    const labels = actions.map(item => item.label)
    assert.deepEqual(b.menu(id).map(item => item.label),labels)
    await actions.find(item => item.label === 'Open chat').onSelect()
    assert.ok(!labels.some(label => /settle|reply|settings|select|archive|stop/i.test(label)))
  }
  assert.ok(!b.find(n => n.props?.label === 'Settle'))
  await b.menu('lead').find(item => item.label === 'Quick preview').onSelect()
  assert.ok(b.find(n => n.children === 'Refresh'))
  assert.ok(!b.find(n => n.props?.class === 'mc-field' && n.children[0] === 'Reply'))
  assert.deepEqual(b.calls,[['show','lead'],['show','sub']])
})

test('All chats discovers a third synced worktree before its chats load and isolates idle personas', async t => {
  const path = '/work/release'
  const projects = ['/a','/b']
  const runs = [mangoRun('one','Build',{},'/a'), mangoRun('two','Test',{}),
    mangoRun('three','Ship',{lead:'lead'},path,'environment')]
  const calls = []
  const store = { threads:[], show:id => calls.push(['show',id]), setStatus:assert.fail }
  const workspace = {
    openProject:async p => { calls.push(['open',p]); projects.push(p) },
    setActiveProject:p => calls.push(['active',p]),
  }
  const b = board({ store, workspace, threads:[], onDispose:fn => t.after(fn),
    orchestrator:{ runs, current:p => runs.find(r => r.projectPath === p) },
  },projects)
  const openThird = () => {
    const menu = openSwitcher(b)
    assert.deepEqual(menu.ids().sort(),['one','three','two'])
    menu.open('three')
  }
  openThird()
  assert.ok(b.find(n => n.children === 'No team chats yet.'))
  const panel = () => b.find(hasClass('mc-insights'))
  assert.match(renderedText(b.find(hasClass('mc-run-overview'))),/Planning/)
  b.find(hasClass('mc-run-overview')).props.onClick()
  assert.equal(b.find(hasClass('mc-phase'),panel()),undefined)
  const previews = () => b.all(n => n.type === 'button' && n.children === 'Preview',panel())
  assert.equal(previews().length,0)
  const idle = (id,run) => ({ id, title:id, projectPath:path, status:'working', agent:'codex',
    team:run && { run }, messages:[{role:'agent',parts:[{ type:'text', text:'Update from ' + id }],usage:{input:10,output:0}}] })
  store.threads.push(idle('lead'),idle('reviewer','three'),idle('private'),idle('old','unknown'))
  const card = id => b.find(n => n.props?.role === 'button' && n.props.key === id)
  assert.ok(card('lead') && card('reviewer') && !card('private') && !card('old'))
  assert.match(b.find(n => n.props?.class === 'mc-sum').props.title,/20 tokens/)
  assert.equal(previews().length,1)
  await previews()[0].props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.match(renderedText(b.find(hasClass('mc-message'))),/Update from lead/)
  assert.ok(!b.find(n => n.props?.class === 'mc-field' && n.children[0] === 'Reply'))
  assert.ok(!b.find(n => n.children === 'Reply' || n.props?.label === 'Settle'))
  b.click('← All chats')
  assert.ok(!card('lead') && !card('reviewer') && !card('private'))
  openThird()
  b.click('Open orchestrator')
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(calls,[['open',path],['active',path],['show','orchestrator\u0001'+path]])
})

test('Open orchestrator checks local project membership and current run after opening', async t => {
  const projects = ['/a']
  const run = mangoRun('third','Ship',{},'/closed','environment')
  let current = run
  const calls = []
  const workspace = { openProject:async () => ({path:'/closed'}), setActiveProject:p => calls.push(p) }
  const b = board({ threads:[], store:{show:id => calls.push(id)}, workspace,
    orchestrator:{runs:[run],current:()=>current}, onDispose:fn=>t.after(fn) },projects)
  openSwitcher(b).open('third')
  b.click('Open orchestrator')
  await new Promise(resolve => setImmediate(resolve))
  workspace.openProject = async p => { projects.push(p); current = {id:'replacement'} }
  b.click('Open orchestrator')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(b.warnings.length,2)
  assert.deepEqual(calls,[])
})

const hasClass = name => n => String(n.props?.class ?? '').split(/\s+/).includes(name)
function renderedText(node) {
  if (Array.isArray(node)) return node.map(renderedText).join(' ')
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  return node?.children ? renderedText(node.children) : ''
}

test('Run insights discloses the selected project’s phases, assignments and reports', async t => {
  const run = mangoRun('catalog','Release',{ worker:'schema' },'/a')
  run.personas[1].name = 'Data engineer'
  run.planned = true
  run.phases = [
    { id:'schema', title:'Migration', goal:'Preserve existing rows', status:'done', rounds:[],
      summary:'Schema deployed', checks:['Old records still load'], tasks:[
        { id:'index', persona:'worker', title:'Index records', brief:'Cover the lookup query',
          status:'done', report:'Verified 42 rows after migration.' },
      ] },
    { id:'import', title:'Import', goal:'Read legacy files', skipped:true, status:'done', rounds:[],
      tasks:[{ id:'legacy', persona:'worker', title:'Legacy mapping', status:'pending' }] },
    { id:'search', title:'Search', goal:'Find recently added records', status:'working', rounds:[],
      tasks:[{ id:'lookup', persona:'worker', title:'Add lookup', brief:'Use the new index', status:'working' }] },
  ]
  const other = mangoRun('billing','Release',{ worker:'invoices' })
  other.personas[1].name = 'Accountant'
  other.planned = true
  other.phases = [{ id:'schema', title:'Invoices', goal:'Export receipts', status:'pending', rounds:[] }]
  const b = await runBoards(t,[run,other],[{ id:'schema', projectPath:'/a' },{ id:'invoices' }])
  const insights = () => b.find(hasClass('mc-insights'))
  assert.equal(insights(),undefined)
  b.openRun('catalog')
  const overview = () => b.find(hasClass('mc-run-overview'))
  assert.equal(overview().props['aria-expanded'],'false')
  assert.equal(insights(),undefined)
  assert.match(renderedText(overview()),/Run insights.*1 [/] 2 phases/)
  overview().props.onClick()
  assert.equal(overview().props['aria-expanded'],'true')
  const panel = insights()
  assert.ok(panel,'Selected run has insights')
  const phases = b.all(hasClass('mc-phase'),panel)
  assert.equal(phases.length,3)
  assert.ok(phases.some(phase => /Import.*Skipped/.test(renderedText(phase))))
  const migration = phases.find(n => renderedText(n).includes('Migration'))
  assert.equal(migration.type,'details')
  assert.match(renderedText(migration),/Preserve existing rows/)
  assert.match(renderedText(migration),/Schema deployed/)
  assert.match(renderedText(migration),/Old records still load/)
  assert.doesNotMatch(renderedText(migration),/Add lookup/)
  const task = b.find(hasClass('mc-task'),migration)
  assert.equal(task.type,'details')
  assert.match(renderedText(b.find(n => n.type === 'summary',task)),/Index records/)
  assert.match(renderedText(task),/Data engineer/)
  assert.match(renderedText(task),/Cover the lookup query/)
  assert.match(renderedText(task),/Verified 42 rows after migration\./)
  const team = b.find(hasClass('mc-insights-team'),panel)
  assert.ok(team)
  const people = b.all(hasClass('mc-insight-person'),team)
  assert.equal(people.length,2)
  const worker = people.find(n => renderedText(n).includes('Data engineer'))
  assert.match(renderedText(worker),/1 of 2 tasks done/)
  assert.match(renderedText(worker),/Add lookup/)
  assert.doesNotMatch(renderedText(panel),/Invoices|Accountant/)
  b.openRun('billing')
  overview().props.onClick()
  assert.match(renderedText(insights()),/Export receipts/)
  assert.match(renderedText(insights()),/Accountant/)
  assert.doesNotMatch(renderedText(insights()),/Data engineer|migration|undefined|NaN/i)
  assert.equal(b.find(hasClass('mc-task'),insights()),undefined)
  run.phases.at(-1).status = 'done'
  run.phases.at(-1).tasks[0].status = 'done'
  b.openRun('catalog')
  const progress = b.find(n => n.type === 'progress',overview())
  assert.equal(progress.props.max,2)
  assert.equal(progress.props.value,2)
  assert.match(renderedText(insights()),/Verified 42 rows/)
  b.click('← All chats')
  assert.equal(insights(),undefined)
})

test('roster only previews the current conversation matching project, run and persona', async t => {
  const run = mangoRun('active','Search',{ worker:'current' })
  const other = mangoRun('other','Search',{ worker:'elsewhere' },'/a')
  const team = { run:'active', persona:'worker' }
  const b = await runBoards(t,[run,other],[
    { id:'current', team }, { id:'previous', team },
    { id:'elsewhere', projectPath:'/a', team:{ run:'other', persona:'worker' } },
    { id:'wrong-person', team:{ run:'active', persona:'lead' } },
    { id:'wrong-run', team:{ run:'previous', persona:'worker' } },
  ])
  b.openRun('active')
  b.find(hasClass('mc-run-overview')).props.onClick()
  const previews = () => {
    const roster = b.find(hasClass('mc-insights-team'))
    assert.ok(roster,'Selected run has a roster')
    return b.all(n => n.type === 'button' && n.children === 'Preview',roster)
  }
  assert.equal(previews().length,1)
  await previews()[0].props.onClick()
  await b.click('Open chat')
  assert.deepEqual(b.calls,[['show','current']])
  for (const id of ['elsewhere','wrong-person','wrong-run','missing']) {
    run.chats.worker = id
    assert.equal(previews().length,0,id)
  }
})

test('assignment diffs open and close inside the dedicated mission details tab', async t => {
  const role = 'Developer'
  const mission = {
    id:'release', version:1, owner:'main', status:'completed', events:[], decisions:[],
    config:{ project:'/b', name:'Release', roles:[], agent:'codex', limit:1 },
    tasks:[{ id:'task', chatId:'chat', role, kind:'work', paths:[], status:'completed', depends:[] }],
    runs:[{ taskId:'task', chatId:'chat', replyId:'reply', role, files:['main.js'] }],
  }
  const b = board({
    threads:[{ id:'chat', title:role, status:'working', projectPath:'/b', messages:[{ id:'reply', role:'agent',
      parts:[{ type:'tool', tool:'edit', status:'ok', target:'main.js', diff:[{ kind:'add', text:'edited' }] }] }] }],
    onDispose:fn => t.after(fn),
    data:{ list:async collection => collection === 'missions' ? [{ id:mission.id, data:mission, rev:1 }] : [],
      get:async () => null, write:async () => [] },
  })
  await new Promise(resolve => setImmediate(resolve))
  b.find(hasClass('mc-mission-launch')).props.onClick()
  b.click('Team details')
  b.click('Inspect assignment diffs')
  const dialog = () => b.find(n => n.type === 'dialog' && n.props['aria-label'] === 'Reported file changes')
  assert.ok(dialog())
  dialog().props.onCancel()
  assert.ok(!dialog())
  assert.equal(b.find(n => n.type === 'h2').children,'Release')
})

test('Mango boards start with one team grid and keep grouping changes per run', async t => {
  const b = await runBoards(t,[mangoRun('one','Build',{lead:'a',worker:'b'}),mangoRun('two','Test',{lead:'c'})],[
    {id:'a',status:'running'}, {id:'b',status:'working'}, {id:'c',status:'working'},
  ])
  const group = key => b.find(n => n.props?.key === key)
  b.openRun('one')
  assert.ok(group('team:chats'))
  assert.ok(b.card('a') && b.card('b') && !b.card('c'))
  b.options()
  b.click('Status')
  assert.ok(group('status:running') && group('status:recent'))
  b.openRun('two')
  assert.ok(group('team:chats'))
  assert.ok(!b.card('a') && !b.card('b') && b.card('c'))
  b.openRun('one')
  assert.ok(group('status:running'))
  b.options()
  b.click('Team')
  assert.ok(group('team:chats'))
})

test('Status shows one launcher per synced running team even without loaded worktree chats', () => {
  const runs = [
    mangoRun('first','Release',{lead:'a'}),
    mangoRun('second','Release',{lead:'b'}),
    mangoRun('third','Design',{},'/closed/site','environment'),
    {...mangoRun('old','History',{}), archived:true},
    {...mangoRun('later','Later',{}), status:'paused'},
  ]
  const threads = ['a','b'].map(id => ({
    id, title:'Chat ' + id, projectPath:'/b', agent:'codex', messages:[],
    status:id === 'a' ? 'error' : 'running',
  }))
  const state = {threads, orchestrator:{runs}}
  const launchers = b => b.all(hasClass('mc-team-launch'))
  const b = board(state)
  const rows = launchers(b)
  assert.equal(rows.length,3)
  for (const [i,row] of rows.entries()) {
    assert.equal(b.find(n => n.type === 'strong',row).children,['1 · Release','2 · Release','Design'][i])
    assert.match(row.props.title,/lead · worker/)
  }
  assert.match(rows[2].props.title,/Read-only/)
  assert.equal(b.find(n => n.props?.class === 'mc-meter' && n.props.key === 'all').children[1].children,'2')
  assert.equal(b.find(hasClass('mc-run-counts'),rows[0]).children,'(1 error)')
  assert.ok(!b.find(n => n.props?.role === 'button' && n.props.key === 'a'))
  b.query().onInput({target:{value:'Design'}})
  assert.equal(launchers(b).length,1)
  launchers(b)[0].props.onClick()
  assert.equal(b.opened.at(-1).key,'mango:third')
  assert.equal(launchers(b).length,0)
  assert.equal(launchers(board({...state,threads:[]})).length,3)
  assert.equal(launchers(board({...state,view:{privacy:true}})).length,0)
  assert.equal(launchers(board({...state,view:{hiddenProjects:['/a']}})).length,2)
  assert.equal(launchers(board({...state,view:{groupBy:'project'}})).length,0)
})

test('native run tools follow live events and keep disclosure, filters and copy scoped to the tab', async t => {
  const first = mangoRun('first','First',{})
  const second = mangoRun('second','Second',{},'/a')
  const b = await runBoards(t,[first,second],[])
  const control = name => b.find(hasClass(name))
  assert.equal(control('mc-run-tools-panel'),undefined)
  b.openRun('first')
  assert.equal(control('mc-activity'),undefined)
  const header = control('mc-run-header')
  assert.ok(!b.find(n => n.children === 'Missions'))
  assert.ok(b.find(hasClass('mc-activity-toggle'),header))
  assert.ok(b.find(n => n.props?.['aria-label'] === 'Copy handoff',header))
  control('mc-run-overview').props.onClick()
  assert.ok(control('mc-insights'))
  control('mc-activity-toggle').props.onClick()
  assert.equal(control('mc-insights'),undefined)
  b.find(n => n.props?.['aria-label'] === 'Activity category').props.onChange({ target:{ value:'task' } })
  first.events.push({ at:1, kind:'started' },{ at:2, kind:'task-started' })
  assert.equal(b.all(hasClass('mc-activity-row')).length,1)
  b.openRun('second')
  assert.equal(control('mc-activity'),undefined)
  const original = Object.getOwnPropertyDescriptor(globalThis,'navigator')
  t.after(() => {
    if (original) Object.defineProperty(globalThis,'navigator',original)
    else delete globalThis.navigator
  })
  let copied
  const clipboard = { writeText:text => { copied = text } }
  Object.defineProperty(globalThis,'navigator',{ configurable:true, value:{ clipboard } })
  await b.click('Copy handoff')
  assert.match(copied,/Second/)
  assert.doesNotMatch(copied,/First/)
  assert.equal(b.warnings.at(-1).kind,'success')
  b.openRun('first')
  assert.equal(b.find(n => n.props?.['aria-label'] === 'Activity category').props.value,'task')
  clipboard.writeText = async () => { throw Error('Denied') }
  await b.click('Copy handoff')
  assert.equal(b.warnings.at(-1).kind,'error')
  assert.deepEqual(b.calls,[])
})

test('Status launchers show real phase progress without counting skipped phases or inventing a plan', () => {
  const working = mangoRun('work','Implementation',{})
  working.phases = [
    { id:'first', title:'Plan', status:'done' },
    { id:'skip', title:'Removed', status:'done', skipped:true },
    { id:'work', title:'Build', status:'working' },
  ]
  const planning = {...mangoRun('initial','New team',{}),phases:[]}
  const b = board({threads:[],orchestrator:{runs:[working,planning]}})
  const launch = () => b.find(hasClass('mc-launch-progress'))
  const count = () => launch().props
  assert.equal(b.all(hasClass('mc-launch-progress')).length,1)
  assert.equal(count()['aria-valuemax'],2)
  assert.equal(count()['aria-valuenow'],1)
  assert.match(count()['aria-label'],/Build/)
  working.phases[2].status = 'done'
  assert.equal(count()['aria-valuenow'],2)
  assert.doesNotMatch(count()['aria-label'],/Build/)
  assert.equal(b.all(hasClass('mc-team-launch')).length,2)
})

function settleRun(b, root) {
  const button = b.find(hasClass('mc-run-more'),root)
  button.props.onClick({ currentTarget:{}, preventDefault() {} })
  b.menu().find(item => item.label === 'Settle').onSelect()
}

test('Settle hides just one read-only team and its descendants across reloads, without touching Mango', t => {
  const runs = [
    { ...mangoRun('first','Release',{lead:'lead'},'/b','environment'), status:'done' },
    { ...mangoRun('other','Release',{lead:'other'},'/b','environment'), status:'paused' },
  ]
  const chat = id => ({ id, title:id, projectPath:'/b', agent:'codex', status:'working', messages:[] })
  const threads = [chat('lead'),{ ...chat('child'), parentId:'lead' },chat('other'),chat('personal')]
  const original = structuredClone({runs,threads})
  const state = { threads, orchestrator:{runs}, onDispose:fn => t.after(fn), keepTabs:true }
  const b = board(state)
  const first = b.find(n => n.props?.key === 'status:mango:first')
  assert.ok(first)
  assert.ok(!b.find(hasClass('mc-run-settle'),b.find(hasClass('mc-team-launch'),first)))
  settleRun(b,first)
  assert.deepEqual(b.opened,[])
  assert.deepEqual({runs,threads},original)
  assert.deepEqual(state.settledOrchestrators,['first'])
  runs[0].title = 'Renamed'
  const next = board(state)
  const shown = () => next.all(hasClass('mc-run-card')).map(n => n.props.key)
  assert.deepEqual(shown(),['status:mango:other'])
  assert.equal(next.find(n => n.props?.key === 'all' && hasClass('mc-meter')(n)).children[1].children,'2')
  const menu = openSwitcher(next)
  assert.deepEqual(menu.ids(),['other'])
  menu.filter('settled')
  assert.deepEqual(menu.ids(),['first'])
  assert.equal(menu.settle('first')['aria-label'],'Restore Renamed')
  menu.open('first')
  assert.ok(next.find(n => n.props?.role === 'button' && n.props.key === 'lead'))
  next.click('← All chats')
  assert.deepEqual(shown(),['status:mango:other'])
  const restore = openSwitcher(next)
  restore.filter('settled')
  restore.settle('first').onClick()
  restore.close()
  assert.deepEqual(state.settledOrchestrators,[])
  assert.deepEqual(shown().sort(),['status:mango:first','status:mango:other'])
})

test('a settled running team stays hidden when its chats load and remains reachable with zero visible runs', t => {
  const run = mangoRun('live','Shipping',{})
  const state = { threads:[], orchestrator:{runs:[run]}, onDispose:fn => t.after(fn) }
  const b = board(state)
  settleRun(b)
  assert.equal(run.status,'running')
  assert.equal(b.all(hasClass('mc-team-launch')).length,0)
  assert.match(renderedText(b.find(hasClass('mc-none'))),/restore a team/)
  state.threads.push({id:'lead',title:'Lead',team:{run:'live'},projectPath:'/b',agent:'codex',status:'error',messages:[]})
  const menu = openSwitcher(b)
  assert.deepEqual(menu.ids(),['live'])
  assert.equal(menu.settle('live')['aria-label'],'Restore Shipping')
  menu.close()
  b.options()
  b.click('Project')
  assert.ok(!b.find(n => n.props?.key === 'lead' && n.props?.role === 'button'))
  b.warnings.at(-1).action.run()
  assert.ok(b.find(n => n.props?.key === 'lead' && n.props?.role === 'button'))
  assert.deepEqual(state.settledOrchestrators,[])
})

test('settling from a team tab preserves the tab and favorites but hides the team from the main board', async t => {
  const b = await runBoards(t,[
    mangoRun('one','Build',{lead:'a'}),mangoRun('two','Test',{lead:'b'}),
  ],[{id:'a'},{id:'b'}])
  b.openRun('two')
  const menu = openSwitcher(b)
  menu.favorite('two').onClick()
  menu.settle('two').onClick()
  assert.deepEqual(menu.ids(),['one'])
  menu.close()
  assert.ok(b.card('b'))
  b.click('← All chats')
  assert.ok(!b.card('b'))
  const restore = openSwitcher(b)
  restore.filter('settled')
  restore.settle('two').onClick()
  assert.deepEqual(restore.ids(),['two','one'])
  assert.equal(restore.favorite('two')['aria-pressed'],'true')
  restore.close()
  assert.ok(b.find(n => n.props?.key === 'status:mango:two'))
  assert.deepEqual(b.calls,[])
})

test('orchestrator tiles count unread results per run and keep full chats inside the team', async t => {
  const runs = [mangoRun('one','Build',{lead:'a',worker:'b',review:'c'}), mangoRun('two','Ship',{lead:'d'})]
  const finished = id => ({ id, status:'done', seen:false, messages:[{role:'agent',outcome:'done'}] })
  const b = await runBoards(t,runs,[finished('a'),finished('b'),{id:'c',status:'waiting'},finished('d'),finished('personal')])
  const counts = () => b.all(hasClass('mc-run-counts')).map(n => n.children)
  assert.deepEqual(counts(),['(1 waiting · 2 finished)','(1 finished)'])
  assert.ok(b.card('personal'))
  assert.ok(!b.card('a') && !b.card('b') && !b.card('c') && !b.card('d'))
  b.query().onInput({target:{value:'a'}})
  assert.ok(!b.card('a'))
  b.query().onInput({target:{value:''}})
  b.find(hasClass('mc-team-launch')).props.onClick()
  assert.ok(b.card('a') && b.card('b') && b.card('c'))
  assert.ok(!b.card('d'))
})

test('one collapsible grid disambiguates teams and summarizes team chats even when folded', t => {
  const runs = [mangoRun('one','Build',{lead:'a'},'/alpha'),mangoRun('two','Build',{},'/beta')]
  const state = {
    threads:[{id:'a',title:'Lead',projectPath:'/alpha',status:'error',agent:'codex',messages:[]}],
    orchestrator:{runs}, onDispose:fn => t.after(fn),
  }
  const b = board(state,['/alpha','/beta'])
  assert.equal(b.all(hasClass('mc-run-grid')).length,1)
  assert.equal(b.all(hasClass('mc-team-all')).length,0)
  assert.equal(b.find(hasClass('mc-find-runs'), b.find(hasClass('mc-top'))),undefined)
  assert.deepEqual(b.all(hasClass('mc-team-launch')).map(n=>b.find(c=>c.type==='strong',n).children),
    ['Build · alpha','Build · beta'])
  const toggle = () => b.find(hasClass('mc-runs-fold')).props.onClick()
  toggle()
  assert.equal(b.all(hasClass('mc-team-launch')).length,0)
  assert.ok(!b.find(n=>n.props?.key==='a' && n.props.role==='button'))
  assert.equal(b.find(hasClass('mc-run-counts')).children,'(1 error)')
  assert.equal(board(state,['/alpha','/beta']).find(hasClass('mc-runs-fold')).props['aria-expanded'],'false')
  b.query().onInput({target:{value:'Build'}})
  assert.equal(b.all(hasClass('mc-team-launch')).length,2)
  b.query().onInput({target:{value:''}})
  assert.equal(b.all(hasClass('mc-team-launch')).length,0)
  toggle()
  assert.equal(b.all(hasClass('mc-team-launch')).length,2)
})

test('Settled opens restoration directly from the group even after hiding every run', t => {
  const state = {
    threads:[{id:'solo',title:'Unrelated',projectPath:'/b',agent:'codex',messages:[],status:'working'}],
    orchestrator:{runs:[mangoRun('one','Build',{}),mangoRun('two','Test',{})]}, onDispose:fn=>t.after(fn),
  }
  const b = board(state)
  const restore = () => {
    b.find(hasClass('mc-settled-runs')).props.onClick({})
    assert.equal(b.find(hasClass('mc-run-filter')).props.value,'settled')
    const rows = b.all(hasClass('mc-run-row'))
    assert.deepEqual(rows.map(n=>n.props.key),['one'])
    b.find(hasClass('mc-run-settle'),rows[0]).props.onClick()
    b.find(hasClass('mc-find-runs')).props.onClick({})
  }
  settleRun(b)
  restore()
  settleRun(b)
  settleRun(b)
  assert.equal(b.all(hasClass('mc-run-card')).length,0)
  assert.ok(b.find(n=>n.props?.key==='solo' && n.props.role==='button'))
  b.find(hasClass('mc-settled-runs')).props.onClick({})
  assert.deepEqual(b.all(hasClass('mc-run-row')).map(n=>n.props.key),['one','two'])
  b.find(hasClass('mc-run-settle')).props.onClick()
  assert.deepEqual(state.settledOrchestrators,['two'])
  assert.equal(b.find(hasClass('mc-run-card')).props.key,'status:mango:one')
})
