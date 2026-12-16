import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { linkWindows, windowActivity, buildBoard } from './main.js'

const running = id => ({
  id, title: id, projectPath: '/project-' + id, agent: 'codex', status: 'running', updatedAt: 100,
  messages: [{ role: 'agent', createdAt: 10, parts: [{ type: 'text', text: 'private' }] }],
})

test('only active card metadata crosses windows, including approval state without commands', () => {
  const request = running('approval')
  request.messages[0].parts.push({ type: 'approval', state: 'pending', command: 'private' })
  const snapshot = windowActivity([request, running('live'), { ...running('old'), status: 'working' },
    { ...running('hidden'), archived: true }], new Map([['live', 5]]))
  assert.deepEqual(snapshot.map(t => [t.status, t.start]), [['waiting', 10], ['running', 5]])
  assert.ok(!JSON.stringify(snapshot).includes('private'))
})

test('two windows discover existing runs, route clicks, clear ended runs and remove closed peers', async t => {
  const makeWindow = self => {
    const thread = running(self)
    const calls = []
    let notify, dispose
    const link = linkWindows({
      stores: { byId: () => ({ self, focus: owner => calls.push(['focus', owner]) }) },
      vue: {
        ref: value => ({ value }),
        watch: (get, fn) => { notify = () => fn(get()); notify(); return () => {} },
      },
      chat: { list: () => [thread], get: id => id === self && thread, show: id => calls.push(['show', id]) },
      onDispose: fn => { dispose = fn },
    }, new Map())
    const close = () => { dispose?.(); dispose = null }
    t.after(close)
    return { ...link, calls, close, thread, notify }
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
  b.thread.status = 'working'
  b.notify()
  await until(() => a.peers.value.get('other')?.length === 0)
  b.close()
  await until(() => !a.peers.value.has('other'))
})
