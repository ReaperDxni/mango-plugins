import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { missionRuntime, MISSION_PRESETS } from './main.js'

const work = (id, depends = [], paths = [id]) => ({ id, role: id, instructions: 'Build ' + id, depends, paths })
const plan = (...tasks) => ({ result: 'Plan ready', decisions: ['Coordinates in meters'], tasks })
const complete = { result: 'Verified' }
const approved = { ...complete, corrections: [] }
const options = { project: '/game', agent: 'codex', objective: 'Build the village', name: 'North' }

// Durable data, CLI promises and chat snapshots have separate lifetimes. No
// component is mounted. Reloading drops every bit of plugin-owned memory.
function fixture(test) {
  const docs = new Map(), sessions = new Map(), sends = [], notices = []
  let runtime, dispose, id
  const get = async (collection, key) => structuredClone(docs.get(collection + '/' + key))
  const data = {
    get,
    list: async collection => structuredClone([...docs.values()].filter(d => d.collection === collection)),
    async write(ops) {
      for (const op of ops) {
        if (op.op === 'put') assert.ok(Buffer.byteLength(JSON.stringify(op.data)) <= 1024 * 1024)
        if (op.expectedRev != null) assert.equal(op.expectedRev, docs.get(op.collection + '/' + op.id)?.rev || 0)
      }
      return ops.map(({ collection, id, expectedRev, data }) => {
        const doc = { collection, id, data, rev: (docs.get(collection + '/' + id)?.rev || 0) + 1 }
        docs.set(collection + '/' + id, structuredClone(doc))
        return structuredClone(doc)
      })
    },
  }
  const mango = {
    vue: { ref: value => ({ value }) }, data, ui: { toast: n => notices.push(n) },
    onDispose: fn => { dispose = fn }, chat: { list: () => [] }, workspace: { openProjects: () => ['/game'] },
  }
  const host = {
    providers: () => [{ id: 'codex' }, { id: 'claude' }], canStop: true,
    async create() { return { id: 'chat' + (sends.length + 1) } },
    snapshot: id => sessions.get(id)?.snapshot,
    async send(m, t, text) {
      const row = docs.get('missions/' + m.id).data
      assert.equal(row.runs.at(-1).chatId, t.chatId)
      assert(!sessions.has(t.chatId))
      sends.push({ ...t, text })
      const { promise, resolve } = Promise.withResolvers()
      sessions.set(t.chatId, { resolve, snapshot: { active: true, requests: 1, waiting: false, files: [] } })
      await promise
    },
    stop(id) { end(id, null, { outcome: 'stopped' }) },
  }
  function end(id, report, { outcome = 'done', ...metrics } = {}) {
    const { snapshot, resolve } = sessions.get(id)
    assert(snapshot.active)
    Object.assign(snapshot, { active: false, tokens: 10, costUsd: 0.1, ...metrics,
      reply: { id: 'reply-' + id, text: JSON.stringify(report), outcome, elapsedMs: 111 } })
    resolve()
  }
  const flush = async () => { await setImmediate(); assert.equal(runtime.error.value, '') }
  const reload = async () => {
    dispose?.()
    runtime = missionRuntime(mango, host)
    await runtime.ready
    await flush()
  }
  test.after(() => dispose?.())
  const act = async (...args) => { await runtime.act(id, ...args); await flush() }
  const start = async extra => {
    await reload()
    id = (await runtime.create({ ...options, ...extra })).id
    assert.equal(sends.length, 0)
    await act('start')
  }
  const finish = async (task, report = complete, extra) => {
    const turn = sends.findLast(t => t.id === task || t.kind === task)
    assert(turn, 'Expected dispatch of ' + task)
    end(turn.chatId, report, extra)
    await flush()
  }
  return { start, act, finish, reload, sessions, sends, data, host, notices,
    state: () => runtime.missions.value.find(m => m.id === id), runtime: () => runtime }
}

test('planning and integration require approval, independent work overlaps, and blocked dependencies wait', async t => {
  const f = fixture(t)
  await f.start()
  await f.finish('plan', plan(work('roads'), work('trees'), work('village', ['roads'])))
  assert.equal(f.state().status, 'plan')
  assert.equal(f.sends.length, 1)
  await assert.rejects(f.act('start'))
  await f.act('approve')
  assert.deepEqual(f.sends.slice(1).map(t => t.id), ['roads', 'trees'])
  await f.finish('roads', { result: 'Roads done' }, { files: ['/game/roads/scene'] })
  assert.equal(f.sends.at(-1).id, 'village')
  assert.match(f.sends.at(-1).text, /Roads done/)
  assert.match(f.sends.at(-1).text, /Coordinates in meters/)
  await f.finish('village')
  assert.equal(f.sends.length, 4)
  await f.finish('trees')
  assert.equal(f.sends.at(-1).kind, 'review')
  assert.match(f.sends.at(-1).text, /Roads done/)
  await f.finish('review', approved)
  assert.equal(f.state().status, 'integration')
  await f.act('approve')
  await f.finish('integrate')
  assert.equal(f.state().status, 'completed')
  assert.equal(f.state().runs.length, 6)
  assert.equal(f.state().runs[1].elapsedMs, 111)
  await f.reload()
  assert.equal(f.state().status, 'completed')
  assert.equal(f.sends.length, 6)
  await f.act('review')
  assert.equal(f.sends.at(-1).kind, 'review')
})

test('waves respect limits, path locks, pause, lead messages and cancellation', async t => {
  const f = fixture(t)
  await f.start({ reviewPlan: false, limit: 1 })
  await f.finish('plan', plan(work('map'), work('level', [], ['Map/one']), work('audio')))
  assert.equal(f.sends.length, 2)
  await f.act('limit', 3)
  assert.deepEqual(f.sends.slice(1).map(t => t.id), ['map','audio'])
  await f.act('pause')
  await f.finish('map')
  await f.finish('audio')
  assert.equal(f.sends.length, 3)
  await f.act('message', 'Preserve the river')
  assert.match(f.sends.at(-1).text, /Preserve the river/)
  await f.finish('message', { result: 'Agreed', decisions: ['No river edits'] })
  assert.equal(f.state().status, 'paused')
  await f.act('resume')
  assert.equal(f.sends.at(-1).id, 'level')
  assert.match(f.sends.at(-1).text, /No river edits/)
  await f.act('cancel')
  assert.equal(f.state().status, 'cancelled')
  assert.equal(f.state().tasks.find(t => t.id === 'level').status, 'cancelled')
  assert.equal(f.sends.length, 5)
  await assert.rejects(f.act('resume'))
})

test('a failed assignment blocks its dependents and supports explicit reassignment and stop', async t => {
  const f = fixture(t)
  await f.start({ reviewPlan: false, retries: 2 })
  await f.finish('plan', plan(work('map'), work('forest', ['map'])))
  await f.finish('map', {}, { outcome: 'error' })
  assert.equal(f.state().status, 'blocked')
  await assert.rejects(f.act('resume'))
  await f.act('reassign', { id: 'map', role: 'Artist', agent: 'claude', model: 'opus' })
  await f.act('resume')
  assert.equal(f.sends.at(-1).agent, 'claude')
  await f.act('stop', 'map')
  await f.act('retry', 'map')
  await f.act('resume')
  await f.finish('map')
  assert.equal(f.sends.at(-1).id, 'forest')
})

test('corrections and automated retries are bounded, rejecting a plan sends no workers', async t => {
  const f = fixture(t)
  await f.start({ retries: 1 })
  await f.finish('plan', {}, { outcome: 'error' })
  assert.equal(f.sends.length, 2)
  await f.finish('plan', {}, { outcome: 'error' })
  assert.equal(f.state().status, 'blocked')
  await f.act('retry',f.sends[0].id)
  await f.act('resume')
  await f.finish('plan', plan(work('map')))
  await f.act('reject')
  assert.equal(f.state().status, 'cancelled')
  assert.equal(f.sends.length, 3)
})

test('review corrections are routed to workers with feedback before integration', async t => {
  const f = fixture(t)
  await f.start({ reviewPlan: false, approveIntegration: false, retries: 1 })
  await f.finish('plan', plan(work('map')))
  const correction = { result: 'Fix', corrections: [{ id:'map', feedback:'Fix terrain seams' }] }
  await f.finish('map')
  await f.finish('review', correction)
  assert.match(f.sends.at(-1).text, /Fix terrain seams/)
  await f.finish('map')
  await f.finish('review', correction)
  assert.equal(f.state().status, 'blocked')
  await f.act('resume')
  await f.finish('map')
  await f.finish('review', approved)
  await f.finish('integrate')
  assert.equal(f.state().status, 'completed')
})

test('restoring an in-flight turn observes its chat, never sending it again', async t => {
  const f = fixture(t)
  await f.start({ reviewPlan: false })
  await f.reload()
  assert.equal(f.state().status, 'paused')
  await f.act('resume')
  assert.equal(f.sends.length, 1)
  await f.finish('plan', plan(work('map')))
  await f.reload()
  assert.equal(f.state().status, 'paused')
  assert.equal(f.sends.length, 1)
  await f.act('resume')
  assert.equal(f.sends.at(-1).id, 'map')
  f.sessions.clear()
  await f.reload()
  assert.equal(f.state().status, 'blocked')
  assert.equal(f.sends.length, 2)
})

test('budgets pause at reported limits or unavailable readings and ownership violations block work', async t => {
  const f = fixture(t)
  await f.start({ tokenBudget: 10, reviewPlan: false })
  await f.finish('plan', plan(work('roads')))
  assert.match(f.state().reason, /Token budget/)
  await f.act('budget', { tokenBudget: null, costBudget: 1 })
  await f.act('resume')
  await f.finish('roads', complete, { files: ['elsewhere'], costUsd: null })
  assert.match(f.state().reason, /outside assigned/)
  await f.act('retry', 'roads')
  await f.act('resume')
  assert.match(f.state().reason, /usage unavailable/)
  assert.equal(f.sends.length, 2)
})

test('invalid plans and blocker reports cannot authorize dispatch, presets survive reloads', async t => {
  const f = fixture(t)
  await f.start({ reviewPlan: false })
  await f.runtime().savePreset({ name: 'My team', roles: MISSION_PRESETS[0].roles })
  await f.finish('plan', plan(work('a',['a'])))
  assert.match(f.state().reason, /Circular/)
  await f.act('retry', f.sends[0].id)
  await f.act('resume')
  await f.finish('plan', { blocked:true, result:'Need credentials' })
  assert.match(f.state().reason, /Need credentials/)
  await f.reload()
  assert.equal(f.runtime().presets.value[0].name, 'My team')
  assert.equal(f.sends.length, 2)
})

test('a checkout reserved in another window cannot receive a second mission', async t => {
  const f = fixture(t)
  const claim = { op: 'put', collection:'missionRuntime', id:'checkouts', data:[{ id:'other', root:'/game' }], expectedRev:0 }
  await f.data.write([claim])
  await f.start()
  assert.equal(f.sends.length, 0)
  assert.match(f.state().reason, /Another mission/)
  await f.data.write([{ ...claim, data:[], expectedRev:1 }])
  await f.act('resume')
  assert.equal(f.sends.length, 1)
  await f.act('cancel')
  assert.deepEqual((await f.data.get('missionRuntime','checkouts')).data, [])
})

test('a storage failure before dispatch cannot start a paid session', async t => {
  const f = fixture(t)
  const write = f.data.write
  f.data.write = ops => {
    if (ops[0].data.runs?.length) throw Error('Storage unavailable')
    return write(ops)
  }
  await assert.rejects(f.start(), /Storage unavailable/)
  assert.equal(f.sends.length, 0)
  assert.equal(f.state().runs.length, 0)
  assert.equal(f.notices.length, 1)
})

test('the serial policy limits even non-overlapping work to a single active turn', async t => {
  const f = fixture(t)
  await f.start({ strategy:'serial', limit:5, reviewPlan:false })
  await f.finish('plan', plan(work('map'),work('art')))
  assert.equal(f.sends.length, 2)
  await f.finish('map')
  assert.equal(f.sends.at(-1).id, 'art')
  await f.finish('art', complete, { requests:2 })
  assert.match(f.state().reason, /additional user turn/)
})

test('a replaced or edited dispatch cannot promote a different successful reply to an approved plan', async t => {
  const f = fixture(t)
  await f.start({ reviewPlan:false })
  await f.finish('plan', plan(work('roads')), { reference:'wrong' })
  assert.match(f.state().reason, /Unverified dispatch/)
  assert.equal(f.sends.length, 1)
})

test('a failed orchestrator message requires resume before retrying', async t => {
  const f = fixture(t)
  await f.start()
  await f.finish('plan', plan(work('roads')))
  await f.act('message', 'Clarify the scope')
  await f.finish('message', {}, { outcome:'error' })
  await f.act('retry', f.sends.at(-1).id)
  assert.equal(f.sends.length, 2)
  await f.act('resume')
  assert.equal(f.sends.length, 3)
  await f.finish('message')
  assert.equal(f.state().status, 'plan')
})

test('overlapping checkout reservations protect subdirectories across windows', async t => {
  const f = fixture(t)
  await f.data.write([{ op:'put', collection:'missionRuntime', id:'checkouts',
    data:[{ id:'another', root:'/GAME/levels/' }], expectedRev:0 }])
  await f.start()
  assert.equal(f.sends.length, 0)
  assert.match(f.state().reason, /Another mission/)
})

test('a large UTF-8 history survives recovery and releases its checkout atomically', async t => {
  const f = fixture(t)
  await f.start()
  const files = Array.from({ length:256 }, (_, i) => '森'.repeat(1500) + i)
  await f.finish('plan', plan(work('roads')), { files })
  assert.equal(f.state().status, 'blocked')
  assert.ok((await f.data.list('missionParts')).length > 1)
  assert.deepEqual((await f.data.get('missionRuntime', 'checkouts')).data, [])
  await f.reload()
  assert.deepEqual(f.state().runs[0].files, files)
  await f.act('cancel')
  await f.reload()
  assert.equal(f.state().status, 'cancelled')
})

test('integration cannot complete after a final checkout conflict', async t => {
  const f = fixture(t)
  await f.start({ reviewPlan:false, approveIntegration:false })
  await f.finish('plan', plan(work('roads')))
  await f.finish('roads')
  await f.finish('review', approved)
  f.host.checkWorkspace = async () => 'Unresolved Git conflict'
  await f.finish('integrate')
  assert.equal(f.state().status, 'blocked')
  assert.match(f.state().reason, /Git conflict/)
})

test('cancellation never stops an unrelated follow-up in an assignment chat', async t => {
  const f = fixture(t)
  await f.start()
  const session = f.sessions.get(f.sends[0].chatId)
  session.snapshot.requests = 2
  await f.act('cancel')
  assert.equal(session.snapshot.active, true)
  await f.finish('plan', plan(work('roads')))
  assert.equal(f.state().status, 'cancelled')
  assert.equal(f.sends.length, 1)
})
