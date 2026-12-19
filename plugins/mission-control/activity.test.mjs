import test from 'node:test'
import assert from 'node:assert/strict'
import { runActivity, activityTimeline, runHandoff, copyRunHandoff } from './main.js'

const secret = 'PRIVATE_SENTINEL'
const at = 1750000000000

function sampleRun() {
  return {
    id:'atlas', title:'Atlas', projectPath:'/demo/atlas', status:'running', chats:{},
    goal:secret, planned:true, checks:0, createdAt:at, updatedAt:at+6, activeMs:6,
    personas:['lead','worker','reviewer'].map((role, i) => ({
      id:role, role, name:['Ada','Lin','Sam'][i], brief:secret, focus:role, agent:'codex', model:'test',
    })),
    phases:[
      { id:'p0', title:'Navigation', goal:secret, status:'working', rounds:[], tasks:[
        { id:'t1', title:'Map layers', persona:'worker', status:'done', brief:secret, report:secret },
        { id:'t2', title:'Map legend', persona:'worker', status:'working', brief:secret },
      ] },
      { id:'p1', title:'Old route', status:'done', skipped:true, rounds:[], goal:secret },
      { id:'p2', title:'Directions', status:'pending', rounds:[], goal:secret },
    ],
    messages:[{ id:'m', at:at+3, text:secret, answered:at+4, answer:secret }],
    events:[
      { at, kind:'started' },
      { at:at+1, kind:'phase-started', phase:0, text:'Navigation' },
      { at:at+2, kind:'task-started', persona:'worker', phase:0, text:'Map layers' },
      { at:at+3, kind:'message', text:secret },
      { at:at+4, kind:'steered', persona:'lead', text:secret },
      { at:at+5, kind:'task-done', persona:'worker', phase:0, text:'Map layers' },
      { at:at+5, kind:'task-started', persona:'worker', phase:0, text:'Map legend' },
    ],
  }
}

const h = (type, props, children) => ({ type, props, children })

test('activity resolves phase zero and same-person tasks, newest appended first on ties', () => {
  const run = sampleRun()
  const before = structuredClone(run)
  const rows = runActivity(run)
  assert.deepEqual(rows.map(row => [row.at,row.kind]), run.events.slice().reverse().map(e => [e.at,e.kind]))
  assert.deepEqual(rows, runActivity(run, { category:'all', persona:'all' }))
  assert.deepEqual(rows.map(row => row.category), ['task','task','message','message','task','phase','run'])
  assert.equal(rows[0].persona, 'worker')
  const description = row => [row.label,row.meta].join(' ')
  assert.match(description(rows[0]), /Lin/)
  assert.match(description(rows[0]), /Navigation/)
  assert.match(description(rows[0]), /Map legend/)
  assert.match(description(rows[1]), /Map layers/)
  assert.notEqual(rows[0].label, rows[1].label)
  assert.deepEqual(run, before)
  run.events[0].at = at+6
  assert.equal(runActivity(run)[0].kind, 'started')
})

test('filters intersect and pick up new events on the same synced run', () => {
  const run = sampleRun()
  const filters = { category:'review', persona:'reviewer' }
  assert.deepEqual(runActivity(run, filters), [])
  run.events.push(
    { at:at+7, phase:0, persona:'reviewer', kind:'reviewed', text:secret },
    { at:at+8, phase:0, persona:'lead', kind:'fixed', text:secret },
  )
  assert.deepEqual(runActivity(run, filters).map(row => row.kind), ['reviewed'])
  assert.deepEqual(runActivity(run, { category:'review' }).map(row => row.kind), ['fixed','reviewed'])
  assert.deepEqual(runActivity(run, { persona:'lead' }).map(row => row.kind), ['fixed','steered'])
})

test('missing references and future events never expose raw text or guess another task', () => {
  const run = sampleRun()
  run.events = [
    { at, kind:'task-failed', phase:0, persona:'worker', text:'Map legend: ' + secret },
    { at:at+1, kind:'task-done', phase:0, persona:'worker', text:secret },
    { at:at+2, kind:'reviewed', phase:99, persona:'removed', text:secret },
    { at:at+3, kind:'future-event', text:secret },
  ]
  const rows = runActivity(run)
  assert.equal(rows.length, 4)
  assert.ok(rows.every(row => row.label.trim()))
  assert.match(JSON.stringify(rows.at(-1)), /Map legend/)
  assert.doesNotMatch(JSON.stringify(rows.slice(0,-1)), /Map legend|Map layers/)
  assert.doesNotMatch(JSON.stringify(rows), /PRIVATE_SENTINEL|undefined/)
})

test('handoff and activity stay private and scoped even with matching persona and task ids', () => {
  const run = sampleRun()
  const other = sampleRun()
  other.id = 'other'
  other.title = 'Beacon'
  other.phases[0].title = 'Forecast'
  other.chats = { worker:secret }
  other.note = secret
  other.phases[0].summary = secret
  other.phases[0].rounds.push({ reviews:[{ persona:'reviewer', verdict:'approve', summary:secret, findings:[], at }] })
  const before = structuredClone([run,other])
  const first = runHandoff(run)
  const second = runHandoff(other)
  assert.match(first, /Atlas/)
  assert.match(first, /Navigation/)
  assert.match(first, /Map legend/)
  assert.match(second, /Beacon/)
  assert.match(second, /Forecast/)
  assert.doesNotMatch(first, /Beacon|Forecast/)
  assert.doesNotMatch(second, /Atlas|Navigation/)
  assert.deepEqual(runHandoff(run), first)
  for (const item of [run,other]) {
    const timeline = activityTimeline(h, item, {}, () => {})
    assert.doesNotMatch(JSON.stringify([runActivity(item),timeline,runHandoff(item)]), /PRIVATE_SENTINEL/)
  }
  assert.deepEqual([run,other], before)
})

test('clipboard writes only on explicit copy and propagates rejection', async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'navigator', original)
    else delete globalThis.navigator
  })
  const writes = []
  const clipboard = { async writeText(text) { writes.push(text) } }
  Object.defineProperty(globalThis, 'navigator', { configurable:true, value:{ clipboard } })
  const run = sampleRun()
  const expected = runHandoff(run)
  activityTimeline(h, run, {}, () => {})
  assert.deepEqual(writes, [])
  await copyRunHandoff(run)
  assert.deepEqual(writes, [expected])
  const denied = new Error('clipboard denied')
  clipboard.writeText = async () => { throw denied }
  await assert.rejects(copyRunHandoff(run), error => error === denied)
})

function* walk(node) {
  if (Array.isArray(node)) {
    for (const child of node) yield* walk(child)
  } else if (node && typeof node === 'object') {
    yield node
    yield* walk(node.children)
  }
}

test('labelled timeline controls distinguish a new run from no matches and recover live', () => {
  const run = sampleRun()
  const filters = {}
  const render = () => [...walk(activityTimeline(h, run, filters, (key, value) => { filters[key] = value }))]
  const empty = () => render().find(n => n.props?.role === 'status')?.children
  const selects = render().filter(n => n.type === 'select')
  assert.equal(selects.length, 2)
  const category = selects.find(n => /category/i.test(n.props['aria-label']))
  const persona = selects.find(n => /persona/i.test(n.props['aria-label']))
  assert.deepEqual(category.children.map(n => n.props.value).sort(), ['all','message','phase','review','run','task'])
  assert.equal(persona.children.find(n => n.props.value === 'reviewer').children, 'Sam')
  category.props.onChange({ target:{ value:'review' } })
  persona.props.onChange({ target:{ value:'reviewer' } })
  assert.deepEqual(filters, { category:'review', persona:'reviewer' })
  const noMatches = empty()
  assert.ok(noMatches)
  run.events = []
  const noEvents = empty()
  assert.ok(noEvents)
  assert.notEqual(noMatches, noEvents)
  run.events.push({ at, kind:'reviewed', phase:0, persona:'reviewer' }, { at:at+1, kind:'paused' })
  assert.equal(empty(), undefined)
  const items = render().filter(n => n.props?.role === 'listitem')
  assert.equal(items.length, 1)
  assert.match(JSON.stringify(items), /Sam/)
})

test('handoff excludes skipped phases and gives status-specific next steps without notes or summaries', () => {
  const run = sampleRun()
  run.note = secret
  run.noteCode = { code:'turnError', detail:secret }
  run.phases[0].tasks[1].status = 'failed'
  run.phases[0].tasks[1].report = secret
  for (const [status, action] of [['paused', /resume/i], ['failed', /retry|resolve|inspect/i]]) {
    run.status = status
    const text = runHandoff(run)
    assert.match(text, new RegExp(status, 'i'))
    assert.match(text, /0\s*\/\s*2/)
    assert.match(text, /Map legend/)
    assert.match(text, action)
    assert.doesNotMatch(text, /PRIVATE_SENTINEL|Old route/)
  }
  run.status = 'done'
  run.summary = secret
  run.phases[0].tasks[1].status = 'done'
  for (const phase of run.phases) phase.status = 'done'
  const text = runHandoff(run)
  assert.match(text, /2\s*\/\s*2/)
  assert.match(text, /verify|sign.off|final/i)
  assert.doesNotMatch(text, /PRIVATE_SENTINEL|Old route|resume|retry/i)
})

test('untitled chatless runs never fall back to the goal or prompt for a handoff', () => {
  const run = { ...sampleRun(), title:'', prompt:secret, phases:[], events:[], personas:[], status:'draft' }
  assert.deepEqual(runActivity(run), [])
  const text = runHandoff(run)
  assert.match(text, /draft/i)
  assert.doesNotMatch(text, /PRIVATE_SENTINEL|undefined/)
})

test('activity and handoff keep the original phase number after a skipped phase', () => {
  const run = {
    title:'Migration', status:'running',
    phases:[
      { id:'plan', title:'Plan', status:'done' },
      { id:'import', title:'Import', status:'done', skipped:true },
      { id:'export', title:'Export', status:'working' },
    ],
    events:[{ kind:'phase-started', at:123, phase:2 }],
  }
  assert.match(runActivity(run)[0].meta, /Phase 3.*Export/)
  const text = runHandoff(run)
  assert.match(text, /Phase 3.*Export/)
  assert.match(text, /1\s*\/\s*2 phases/)
  assert.doesNotMatch(text, /Import/)
})
