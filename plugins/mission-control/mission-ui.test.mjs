import test from 'node:test'
import assert from 'node:assert/strict'
import { missionPanel, missionConfig, MISSION_PRESETS } from './main.js'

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
    chat:{ get:id => ({ id }) },
  }
  const runtime = {
    error:ref(''), missions:ref(missions), presets:ref([]), canStop:false,
    providers:() => [{ id:'codex', label:'Codex', models:['Model'] }], canWorktree:() => false,
    native:() => [], snapshot:() => null,
    act:async (...args) => calls.push(args),
    create:async config => {
      const m = mission('draft',config)
      missions.push(m)
      return m
    },
    savePreset:async p => runtime.presets.value.push(p),
  }
  const render = missionPanel(mango,runtime,ref(2000),() => {})
  const visit = x => x?.children ? [x,...x.children.flatMap(visit)] : [x]
  const nodes = () => visit(render())
  const label = name => nodes().find(x => x.tag === 'label' && x.children[0] === name).children[1].attrs
  const button = name => nodes().find(x => x.tag === 'button' && x.children[0] === name)
  const click = name => button(name).attrs.onClick()
  return { runtime, calls, nodes, label, button, click }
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
