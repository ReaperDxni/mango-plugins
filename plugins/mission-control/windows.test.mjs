import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { linkWindows, windowActivity, buildBoard, orchestratorCatalog } from './main.js'

const running = id => ({
  id, title: id, projectPath: '/project-' + id, agent: 'codex', status: 'running', updatedAt: 100,
  messages: [{ role: 'agent', createdAt: 10, parts: [{ type: 'text', text: 'private' }] }],
})

test('only non-archived card metadata crosses windows, including approval state without commands', () => {
  const request = running('approval')
  request.messages[0].parts.push({ type: 'approval', state: 'pending', command: 'private' })
  const snapshot = windowActivity([request, running('live'), { ...running('old'), status: 'working' },
    { ...running('hidden'), archived: true }], new Map([['live', 5]]))
  assert.deepEqual(snapshot.map(t => [t.status, t.start]), [['waiting', 10], ['running', 5], ['working', undefined]])
  assert.ok(!JSON.stringify(snapshot).includes('private'))
})

test('two windows discover existing runs, route clicks, retain completed chats and remove closed peers', async t => {
  const makeWindow = self => {
    const thread = running(self)
    const calls = []
    const tabs = [self]
    const claimed = []
    let notify, dispose
    const link = linkWindows({
      stores: { threads: { tabs, threads: [thread] }, byId: () => ({ self, chats: claimed, focus: owner => calls.push(['focus', owner]) }) },
      vue: {
        computed: get => ({ get value() { return get() } }),
        ref: value => ({ value }),
        watch: (get, fn) => { notify = () => fn(get()); notify(); return () => {} },
      },
      chat: { list: () => self === 'main' ? [thread] : [], get: id => id === self && thread, show: id => calls.push(['show', id]) },
      onDispose: fn => { dispose = fn },
    }, new Map())
    const close = () => { dispose?.(); dispose = null }
    t.after(close)
    return { ...link, calls, close, thread, notify, tabs, claimed }
  }
  async function until(fn) {
    for (let i = 0; i < 100 && !fn(); i++) await sleep(10)
    assert.ok(fn())
  }
  const a = makeWindow('main'), b = makeWindow('other')
  await until(() => a.peers.value.get('other')?.length && b.peers.value.get('main')?.length)
  const remote = a.peers.value.get('other')[0]
  assert.equal(remote.remoteWindow, 'other')
  const board = buildBoard({ threads: [remote, a.thread], starts: new Map([['main', 20]]) })
  assert.deepEqual(board.find(c => c.status === 'running').cards.map(c => c.thread.id), ['other', 'main'])
  a.reveal('other', remote.id)
  await until(() => b.calls.length)
  assert.deepEqual(a.calls, [['focus', 'other']])
  assert.deepEqual(b.calls, [['show', 'other']])
  const expectGroup = async group => {
    b.notify()
    await until(() => {
      const columns = buildBoard({ threads: a.peers.value.get('other') ?? [] })
      return columns.length === 1 && columns[0].status === group && columns[0].cards[0].thread.id === 'other'
    })
  }
  b.thread.status = 'working'
  b.thread.messages[0].outcome = 'done'
  b.thread.seen = false
  await expectGroup('finished')
  b.thread.seen = true
  await expectGroup('recent')
  b.tabs.pop()
  b.claimed.push('other')
  b.thread.status = 'done'
  await expectGroup('done')
  b.thread.status = 'error'
  await expectGroup('error')
  b.thread.status = 'running'
  await expectGroup('running')
  b.thread.archived = true
  b.notify()
  await until(() => a.peers.value.get('other')?.length === 0)
  b.close()
  await until(() => !a.peers.value.has('other'))
})

test('waiting children stay visible and attached to their own orchestrator across windows', () => {
  const parent = { ...running('lead'), team:{run:'one',persona:'lead'} }
  const child = { ...running('check'), projectPath:parent.projectPath, parentId:parent.id }
  child.messages[0].parts.push({ type:'approval', state:'pending', command:'private' })
  const snapshot = windowActivity([parent,child], new Map())
  assert.ok(!JSON.stringify(snapshot).includes('private'))
  const threads = snapshot.map(row => ({...row, remoteWindow:'peer', messages:[]}))
  const {byChat} = orchestratorCatalog([],threads)
  assert.equal(byChat.get('check')?.id,'one')
  const cards = buildBoard({threads}).flatMap(col => col.cards)
  assert.equal(cards.find(card => card.thread.id === 'check')?.status,'waiting')
})
