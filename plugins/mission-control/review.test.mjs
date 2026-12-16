import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildBoard, reportedChanges, sharedEdits } from './main.js'

const edit = (target, status = 'ok') => ({
  type: 'tool', tool: 'edit', target, status, diff: [{ kind: 'add', text: 'first' }],
})
const chat = (id, parts, extras = {}) => ({
  id, title: id, projectPath: '/work/repo', status: 'running', agent: 'claude',
  messages: [{ role: 'agent', parts }], ...extras,
})

test('shared file hints count each active chat once and separate worktrees and projects', () => {
  const active = chat('A', [edit('./main.js'), edit('main.js')])
  const others = [
    chat('B', [edit('/work/repo/main.js', 'running')]),
    chat('C', [edit('main.js')], { worktree: '/work/branch' }),
    chat('D', [edit('main.js')], { projectPath: '/work/other' }),
    chat('E', [edit('main.js')], { status: 'working' }),
    chat('F', [edit('main.js', 'error')]),
  ]
  const shared = sharedEdits([active, ...others])
  assert.equal(shared.size, 2)
  assert.deepEqual(shared.get('A'), ['main.js · B'])
  active.status = 'working'
  assert.equal(sharedEdits([active, ...others]).size, 0)
})

test('shared paths recognize Windows drive letters and backslashes', () => {
  const root = { projectPath: 'C:\\work\\app' }
  const a = chat('A', [edit('Src\\index.ts')], root)
  const b = chat('B', [edit('c:/work/app/src/index.ts')], root)
  assert.equal(sharedEdits([a,b]).size, 2)
})

test('review groups file edits in order, ignores failed writes and keeps the snapshot stable', () => {
  const initial = edit('x')
  const thread = chat('A', [initial, edit('x', 'error'), edit('x'), { ...edit('y'), diff: undefined }])
  thread.messages.push({ idle: true, parts: [edit('z')] })
  const snapshot = reportedChanges(thread)
  initial.diff[0].text = 'changed'
  assert.deepEqual(snapshot.map(f => f.path), ['x', 'y'])
  assert.deepEqual(snapshot[0].lines.map(l => l.text), ['first', 'first'])
  assert.deepEqual(snapshot[1].lines, [])
})

test('a local note can match a filter without modifying the chat', () => {
  const thread = chat('A', [])
  const opts = { threads: [thread], query: 'RECHECK', notes: { A: 'Recheck on Monday' } }
  assert.equal(buildBoard(opts).flatMap(c => c.cards).length, 1)
  assert.equal(buildBoard({ ...opts, notes: {} }).flatMap(c => c.cards).length, 0)
  assert.equal(JSON.stringify(thread).includes('Monday'), false)
})
