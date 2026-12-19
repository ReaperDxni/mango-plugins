import test from 'node:test'
import assert from 'node:assert/strict'
import { missionPanel, orchestratorCatalog, orchestratorRunItems, missionConfig, MISSION_PRESETS } from './main.js'

function panel(missions = []) {
  const calls = []
  const ref = value => ({ value })
  const h = (tag, attrs, content) => {
    const children = typeof content === 'function' ? content() : content
    return { tag, attrs, children:[children].flat().filter(Boolean) }
  }
  const mango = {
    vue:{ h, ref }, workspace:{ activeProject:() => '/repo', openProjects:() => ['/repo'] },
    ui:{ components:{ Button:'button' }, prompt:async () => 'Team copy', toast:o => assert.fail(o.body) },
    chat:{ get:id => ({ id }), show:id => calls.push(['show',id]) },
  }
  const runtime = {
    error:ref(''), missions:ref(missions), presets:ref([]), canStop:false,
    providers:() => [{ id:'codex', label:'Codex', models:['Model'] }], canWorktree:() => false,
    chats:[], snapshot:() => null,
    act:async (...args) => calls.push(args),
    create:async config => {
      const m = mission('draft',config)
      missions.push(m)
      return m
    },
    savePreset:async p => runtime.presets.value.push(p),
  }
  const catalog = { get value() { return orchestratorCatalog(missions,runtime.chats) } }
  const openDashboard = target => {
    render = missionPanel(mango,runtime,ref(2000),() => {},{ catalog, target, display:ref({}) })
  }
  let render = missionPanel(mango,runtime,ref(2000),() => {},{ catalog, openDashboard })
  if (missions.length) openDashboard(catalog.value.entries[0])
  const visit = x => x?.children ? [x,...x.children.flatMap(visit)] : [x]
  const nodes = () => visit(render())
  const label = name => nodes().find(x => x.tag === 'label' && x.children[0] === name).children[1].attrs
  const button = name => nodes().find(x => x.tag === 'button' && x.children[0] === name)
  const click = name => button(name).attrs.onClick()
  return { runtime, calls, nodes, label, button, click, visit }
}

function mission(status, config = missionConfig({ name:'Work', project:'/repo', objective:'Build', agent:'codex' })) {
  return { id:'mission', status, config, tasks:[], runs:[], decisions:[], events:[] }
}

test('copy and edit team roles without changing built-ins, then create a draft before any execution', async () => {
  const { runtime, label, click, calls } = panel()
  const preset = MISSION_PRESETS[0]
  const original = preset.roles[0].name
  label('Team').onChange({ target:{ value:'custom' } })
  label('Copy roles from a preset').onChange({ target:{ value:preset.name } })
  label('Role').onInput({ target:{ value:'Director' } })
  await click('Save as preset')
  assert.equal(preset.roles[0].name,original)
  assert.equal(runtime.presets.value[0].roles[0].name,'Director')
  label('Mission name').onInput({ target:{ value:'North' } })
  label('Objective and instructions').onInput({ target:{ value:'Build a forest.' } })
  await click('Create mission')
  assert.equal(runtime.missions.value[0].config.roles[0].name,'Director')
  assert.deepEqual(calls,[])
  await click('Start mission')
  assert.deepEqual(calls,[['mission','start']])
})

test('dashboard distinguishes pausing from stopping, reports only observed usage and exposes native children as text', async () => {
  const m = mission('running')
  m.tasks.push({ id:'impl', role:'Developer', kind:'work', agent:'codex', paths:[], depends:[], status:'running' })
  m.runs.push({ taskId:'impl', chatId:'chat', startedAt:1000 })
  const { runtime, nodes, button, click, calls } = panel([m])
  runtime.snapshot = () => ({ active:true, agent:'codex', files:['file.js'], costUsd:0, tokens:null,
    children:[{ id:'child', title:'<unsafe>', agent:'codex', children:[] }] })
  assert.ok(nodes().includes('<unsafe>'))
  assert.ok(nodes().some(x => typeof x === 'string' && x.includes('$0.00 reported')))
  assert.ok(!nodes().some(x => typeof x === 'string' && x.includes('0 tokens')))
  assert.ok(!button('Stop agent'))
  await click('Pause scheduling')
  runtime.canStop = true
  m.status = 'paused'
  await click('Stop agent')
  assert.deepEqual(calls,[['mission','pause'],['mission','stop','impl']])
})

test('plan and integration controls only appear at their respective checkpoints', async () => {
  const m = mission('plan')
  const { button, click, calls } = panel([m])
  assert.ok(!button('Approve integration'))
  await click('Approve plan')
  m.status = 'integration'
  assert.ok(!button('Approve plan'))
  await click('Approve integration')
  m.status = 'completed'
  assert.ok(!button('Cancel mission'))
  assert.ok(button('Request review'))
  assert.deepEqual(calls,[['mission','approve'],['mission','approve']])
})

test('the orchestrator groups lead chats above peers, with native children under the owning chat only', async () => {
  const m = mission('running')
  const task = (id,kind,role,status,depends = []) => ({ id,kind,role,status,depends,paths:[],agent:'codex',
    instructions:'Work on '+id,chatId:status==='queued'?null:id+'-chat' })
  m.tasks = [
    task('plan','plan','Lead Developer','completed'),
    task('map','work','Level Designer','completed'),
    task('trees','work','Environment Artist','running',['map']),
    task('qa','work','QA Tester','queued',['trees']),
    task('review','review','Lead Developer','queued',['map','trees','qa']),
    task('update','message','Lead Developer','queued'),
  ]
  m.runs = m.tasks.filter(t => t.chatId).map(t => ({ taskId:t.id,chatId:t.chatId,role:t.role,
    agent:t.agent,endedAt:t.status === 'completed' ? 1000 : null,files:[] }))
  const { runtime, calls, nodes, click, visit } = panel([m])
  runtime.chats = [{ id:'child', parentId:'map-chat' }]
  runtime.snapshot = id => id === 'map-chat' ? { id, children:[
    { id:'child', title:'Terrain study', children:[{ id:'inner', title:'Check slopes' }] },
  ] } : null
  const card = id => nodes().find(n => n.attrs?.['data-chat'] === id)
  const reports = () => nodes().find(n => n.attrs?.['aria-label'] === 'Reports to Lead Developer')
  const ids = node => visit(node).map(n => n.attrs?.['data-chat']).filter(Boolean)
  assert.deepEqual(ids(nodes().find(n => n.attrs?.class === 'mc-m-box mc-m-lead')),['plan-chat'])
  assert.deepEqual(ids(reports()),['map-chat','child','inner','trees-chat'])
  assert.deepEqual(ids(card('child')),['child','inner'])
  assert.deepEqual(ids(card('trees-chat')),['trees-chat'])
  assert.equal(nodes().filter(x => x === 'Terrain study').length,1)
  assert.equal(reports().children.length,3)
  assert.ok(visit(reports().children[2]).includes('Depends on trees (Running)'))
  assert.ok(!visit(reports().children[2]).includes('Open chat'))
  assert.ok(nodes().includes('Message queued. Waiting for active chats to finish.'))
  for (const id of ['plan-chat','map-chat','inner','trees-chat']) {
    await visit(card(id)).find(n => n.tag === 'button' && n.children[0] === 'Open chat').attrs.onClick()
    assert.deepEqual(calls.at(-1),['show',id])
  }
  await click('▾ Hide team · 3')
  assert.ok(!reports() && card('plan-chat'))
  await click('▸ Show team · 3')
  await click('Assignments')
  assert.ok(!reports() && nodes().includes('Specialists · 3 assignments'))
  await click('Orchestrator')
  assert.ok(reports())
})

test('queued reassignments keep previous chats and their original roles separate from the next attempt', async () => {
  const m = mission('blocked')
  m.tasks = [{ id:'ui', role:'Designer', kind:'work', agent:'claude', paths:[], depends:[], status:'queued', chatId:null }]
  m.runs = [{ taskId:'ui', chatId:'prior', role:'Developer', agent:'codex', endedAt:1000, files:[], error:'Missing asset' }]
  const { nodes, click, calls } = panel([m])
  assert.ok(nodes().includes('Designer'))
  assert.ok(nodes().includes('Developer · Attempt 1'))
  assert.equal(nodes().filter(n => n === 'Open chat').length,1)
  assert.ok(nodes().some(n => n.attrs?.['aria-label'] === 'Designer' && !n.attrs['data-chat']))
  await click('Open chat')
  assert.deepEqual(calls,[['show','prior']])
})

test('same names, historical attempts and nested provider chats resolve to the right owner', () => {
  const a = mission('completed')
  a.runs = [{ chatId:'earlier' }, { chatId:'last' }]
  const b = { ...mission('paused'), id:'second', tasks:[{ chatId:'other' }] }
  const { entries, byChat } = orchestratorCatalog([a,b],[
    { id:'earlier' }, { id:'last' }, { id:'other' },
    { id:'child', parentId:'earlier' }, { id:'nested', parentId:'child' },
    { id:'third', parentId:'other' },
    { id:'mission', title:'Work', status:'working' }, { id:'reader', parentId:'mission', status:'running' },
  ])
  assert.deepEqual(entries.map(e => [e.kind,e.id,e.name]),[
    ['mission','mission','Work'],['mission','second','Work'],['native','mission','Work'],
  ])
  assert.equal(byChat.get('nested').mission,a)
  assert.equal(byChat.get('last').mission,a)
  assert.equal(byChat.get('third').mission,b)
  assert.equal(byChat.get('reader'),entries[2])
  assert.equal(entries[2].status,'running')
})

test('Mango teams use explicit run IDs even without the store and retain provider descendants', () => {
  const { entries, byChat } = orchestratorCatalog([], [
    { id:'lead', title:'Lead', status:'working', projectPath:'/repo', team:{ run:'r1', persona:'a' } },
    { id:'worker', title:'Backend', status:'running', projectPath:'/repo', team:{ run:'r1', persona:'b' } },
    { id:'child', parentId:'worker', status:'working', projectPath:'/repo' },
    { id:'other', title:'Lead', status:'working', projectPath:'/repo', team:{ run:'r2', persona:'a' } },
    { id:'ordinary', title:'Lead', status:'working', projectPath:'/repo' },
  ])
  assert.equal(entries.length,2)
  assert.equal(byChat.get('lead').kind,'mango')
  assert.equal(byChat.get('worker').status,'running')
  assert.equal(byChat.get('worker').chatCount,3)
  assert.equal(byChat.get('lead'),byChat.get('child'))
  assert.notEqual(byChat.get('other'),byChat.get('lead'))
  assert.ok(!byChat.has('ordinary'))
})

test('matching IDs and titles keep missions, Mango runs and provider groups distinct', () => {
  const m = mission('paused')
  m.tasks.push({ chatId:'task' })
  const run = { id:m.id, title:m.config.name, projectPath:'/repo', status:'running', chats:{ lead:'current', worker:'mapped' } }
  const chat = (id, props) => ({ id, projectPath:'/repo', title:run.title, status:'working', ...props })
  const { entries, byChat } = orchestratorCatalog([m], [
    chat('task'), chat('mission'), chat('provider',{ parentId:'mission' }),
    chat('nested',{ parentId:'child' }), chat('child',{ parentId:'mapped' }),
    chat('mapped'), chat('current',{ team:{ run:run.id, persona:'lead' } }),
    chat('prior',{ team:{ run:run.id, persona:'lead' } }),
    chat('outside',{ projectPath:'/elsewhere', parentId:'child' }), chat('ordinary'),
  ], [run])
  assert.deepEqual(entries.map(e => e.kind + ':' + e.id).sort(), ['mango:mission','mission:mission','native:mission'])
  assert.deepEqual(orchestratorRunItems(entries,run.id).map(item => item.entry.run),[run])
  assert.equal(byChat.get('task').mission,m)
  assert.equal(byChat.get('provider').kind,'native')
  assert.equal(byChat.get('mission'),byChat.get('provider'))
  const team = byChat.get('current')
  assert.equal(team.run,run)
  assert.equal(team.chatCount,5)
  for (const id of ['mapped','prior','child','nested']) assert.equal(byChat.get(id),team)
  assert.ok(!byChat.has('outside') && !byChat.has('ordinary'))
})

test('run search preserves duplicate names and project labels when narrowed to a single match', () => {
  const run = (id, projectPath, name) => ({
    id, projectPath, title:'Deployment', status:'paused', chats:{}, personas:[{ id:'worker', name }],
  })
  const runs = [run('a','/North/shop','Analyst'), run('b','/North/shop','Reviewer'),
    run('c','/South/shop','Designer')]
  const { entries } = orchestratorCatalog([],[],runs,{ elsewhere:{ b:true } })
  const rows = query => orchestratorRunItems(entries,null,query)
  const all = rows('dEpLoY')
  assert.equal(all.length,3)
  assert.equal(new Set(all.map(row => row.label)).size,3)
  const [a,b,c] = runs.map(run => all.find(row => row.entry.id === run.id))
  assert.notEqual(a.name,b.name)
  assert.equal(a.project,b.project)
  assert.notEqual(a.project,c.project)
  assert.match(b.label,/Read-only/i)
  assert.deepEqual(rows('rEVieWer'),[b])
  assert.deepEqual(rows('sOuTh'),[c])
  assert.deepEqual(rows('absent'),[])
})

test('archived runs stay distinct from every active status even when their last status was running', () => {
  const statuses = ['draft','running','paused','done','failed']
  const runs = statuses.map(status => ({ id:status, status, title:'Build', projectPath:'/repo', chats:{} }))
  runs.push({ ...runs[1], id:'old', archived:true })
  const { entries } = orchestratorCatalog([],[],runs)
  const rows = filter => orchestratorRunItems(entries,'old','',filter,new Set(['paused']))
  const ids = filter => rows(filter).map(row => row.entry.id).sort()
  assert.deepEqual(ids('all'),[...statuses,'old'].sort())
  assert.deepEqual(ids('active'),[...statuses].sort())
  assert.deepEqual(ids('archived'),['old'])
  assert.match(rows('archived')[0].label,/Archived/i)
  for (const status of statuses) assert.deepEqual(ids(status),[status])
  assert.equal(rows('active')[0].entry.id,'paused')
  assert.deepEqual(rows('all').filter(row => row.favorite).map(row => row.entry.id),['paused'])
})

test('environment settings and coordinator ownership make only their own teams read-only', () => {
  const projectPath = 'env://dev/one/shop'
  const runs = ['local','remote','synced','elsewhere'].map(id => ({
    id, projectPath, status:'running', settings:{ where:id === 'remote' ? 'environment' : 'here' },
    chats:{ lead:id },
  }))
  const store = { inEnvironment:{ synced:true }, elsewhere:{ elsewhere:true } }
  const { byChat } = orchestratorCatalog([],runs.map(({ id }) => ({ id, projectPath })),runs,store)
  assert.equal(byChat.get('local').readOnly,false)
  for (const id of ['remote','synced','elsewhere']) assert.equal(byChat.get(id).readOnly,true)
})

test('descendants of missing current chats stay with the run without counting absent parents', () => {
  const run = { id:'build', projectPath:'/repo', chats:{ lead:'missing' } }
  const { entries, byChat } = orchestratorCatalog([],[
    { id:'child', projectPath:'/repo', parentId:'missing' },
    { id:'unrelated', projectPath:'/other', parentId:'missing' },
  ],[run])
  assert.equal(entries.length,1)
  assert.equal(entries[0].chatCount,1)
  assert.equal(byChat.get('child'),entries[0])
  assert.ok(!byChat.has('unrelated'))
})
