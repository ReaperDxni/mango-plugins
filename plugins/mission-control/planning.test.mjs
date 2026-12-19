import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MISSION_PRESETS, missionRoles, missionConfig, missionPrompt, missionReply, missionOwns, missionOverlap,
} from './main.js'

const options = { name:'North', objective:'Develop the northern region', project:'/game', agent:'codex', model:'chosen' }
const plan = { kind:'plan', id:'@plan', role:'Lead Developer' }
const review = { kind:'review', id:'@review', role:'Lead Developer' }
const task = { id:'land', role:'Level Designer', instructions:'Create terrain', depends:[], paths:['Maps/North'] }
const mission = { config:missionConfig(options), tasks:[], decisions:[], messages:[] }
const propose = (tasks, m = mission) => missionReply(m, plan, JSON.stringify({ result:'Survey complete', tasks }))

test('presets include a lead and specialists and can be customized without altering the source', () => {
  assert.deepEqual(MISSION_PRESETS.map(team => [team.name, team.roles.length]), [
    ['Game Development', 5], ['Full Stack Development', 5], ['Bug Investigation', 4],
    ['Code Review', 4], ['Feature Development', 4],
  ])
  for (const team of MISSION_PRESETS) {
    const roles = missionRoles(team.roles)
    assert.ok(roles.every(role => role.instructions))
    roles[1].name = 'Artist'
    assert.notEqual(team.roles[1].name, 'Artist')
    assert.throws(() => missionRoles([roles[0]]))
    assert.throws(() => missionRoles([...roles, { name:'artist' }]))
  }
})

test('mission settings are allowlisted with restrained defaults and bounded resource controls', () => {
  const config = missionConfig({ ...options, tasks:[task], status:'running' })
  assert.equal(config.mode, 'ask')
  assert.equal(config.reviewPlan, true)
  assert.equal(config.approveIntegration, true)
  assert.equal(config.retries, 0)
  assert.equal(config.worktree, false)
  assert.ok(!('status' in config) && !('tasks' in config))
  for (const invalid of [{ agent:'' }, { objective:' ' }, { mode:'auto' }, { strategy:'rush' },
    { worktree:'false' }, { limit:0 }, { limit:9 }, { limit:1.5 }, { retries:-1 }, { retries:4 },
    { costBudget:Infinity }, { costBudget:0 }, { tokenBudget:-1 }, { tokenBudget:0.1 }]) {
    assert.throws(() => missionConfig({ ...options, ...invalid }))
  }
})

test('custom specialist settings alone control provider and model selection', () => {
  const roles = missionRoles(MISSION_PRESETS[0].roles)
  roles[1].agent = 'claude'
  roles[2].model = 'alternate'
  const config = missionConfig({ ...options, team:'custom', roles })
  const m = { ...mission, config }
  const { tasks } = propose([task, { ...task, id:'trees', role:roles[2].name, depends:['land'] }], m)
  assert.deepEqual(tasks.map(t => [t.agent, t.model]), [['claude', ''], ['codex', 'alternate']])
  assert.deepEqual(tasks[1].depends, ['land'])
  assert.throws(() => propose([{ ...task, role:'Extra' }], m), /specialist/)
  assert.throws(() => propose([{ ...task, role:roles[0].name }], m), /specialist/)
  for (const field of ['kind','agent','model','status','session','worktree','mode']) {
    assert.throws(() => propose([{ ...task, [field]:'tampered' }], m), /fields/)
  }
})

test('a plan can be out of order but must be bounded and acyclic with known dependencies', () => {
  const paths = { ...task, id:'paths', depends:['land'] }
  assert.equal(propose([paths, task]).tasks.length, 2)
  assert.throws(() => propose([paths]), /Unknown dependency/)
  assert.throws(() => propose([paths, { ...task, depends:['paths'] }]), /Circular/)
  assert.throws(() => propose([{ ...task, depends:['land'] }]), /Circular/)
  assert.throws(() => propose([task, task]), /unique/)
  assert.throws(() => propose([{ ...task, id:'@review' }]), /ID/)
  assert.throws(() => propose([]))
  assert.throws(() => propose(Array.from({ length:25 }, (_, i) => ({ ...task, id:'t'+i }))), /24/)
})

test('ownership uses path components, rejects ambiguous roots, and treats unspecified scope as exclusive', () => {
  assert.ok(missionOverlap(['Maps'], ['maps\\North.scene']))
  assert.ok(missionOverlap(['src/main.js'], ['./src/']))
  assert.ok(!missionOverlap(['src'], ['src2']))
  assert.ok(missionOverlap([], ['src']))
  assert.ok(missionOwns([], 'Assets/World'))
  assert.ok(missionOwns(['Assets/World'], 'assets/world/forest.prefab'))
  assert.ok(!missionOwns(['Assets/World'], 'assets/world.meta'))
  for (const path of ['.', '/etc', 'a//file', '../b', 'src/../b', 'a\\..\\b', 'C:\\b', '.git/config', 'a/**', 'file:stream']) {
    assert.throws(() => propose([{ ...task, paths:[path] }]))
    assert.ok(!missionOwns([], path))
  }
})

test('reports separate blockers from completion and only a review can request corrections to known assignments', () => {
  const [work] = propose([task]).tasks
  const m = { ...mission, tasks:[plan, work] }
  const parse = (t, report) => missionReply(m, t, JSON.stringify(report))
  const corrections = [{ id:'land', feedback:'Fix terrain seam' }]
  assert.deepEqual(parse(review, { result:'Check', corrections }).corrections, corrections)
  assert.throws(() => parse(work, { result:'Check', corrections }))
  assert.throws(() => parse(review, { result:'Check', corrections:[{ ...corrections[0], id:'@plan' }] }))
  assert.throws(() => parse(review, { result:'Check' }))
  assert.throws(() => parse(work, { blocked:'false', result:'Check' }))
  assert.throws(() => parse(work, { result:' '.repeat(3) }))
  assert.throws(() => missionReply(m, work, 'Done!'), /JSON/)
  const blocked = parse(plan, { result:'Missing asset', blocked:true, tasks:[task], decisions:['unapproved'] })
  assert.deepEqual(blocked, { result:'Missing asset', blocked:true })
  const report = 'Inspecting terrain…\n```json\n{"result":"Checked cliffs"}\n```'
  assert.equal(missionReply(m, work, report).result, 'Checked cliffs')
})

test('prompts carry decisions and reports to workers and the lead while retaining phase-specific restrictions', () => {
  const [land, forest] = propose([task, { ...task, id:'trees', depends:['land'] }]).tasks
  const m = { ...mission, messages:['Use pine trees'], decisions:['World origin 0,0'],
    tasks:[{ ...land, result:'Cliffs done' }, { ...forest, result:'Pines done' }] }
  const prompt = missionPrompt(m, { ...forest, feedback:'Reduce density' })
  for (const phrase of ['Cliffs done', 'World origin 0,0', 'Use pine trees', 'Reduce density', 'Never delegate']) {
    assert.ok(prompt.includes(phrase))
  }
  assert.match(missionPrompt(m, plan), /Read-only/)
  assert.match(missionPrompt(m, review), /Pines done/)
  assert.match(missionPrompt(m, { ...review, kind:'message', instructions:'What changed?' }), /What changed/)
  assert.match(missionPrompt(m, { ...review, kind:'integrate' }), /Run the available tests/)
  const readOnly = { ...m, config:missionConfig({ ...options, mode:'plan' }) }
  assert.match(missionPrompt(readOnly, land), /Read-only/)
  assert.match(missionPrompt(readOnly, { ...review, kind:'integrate' }), /Read-only/)
})
