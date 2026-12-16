import test from 'node:test'
import assert from 'node:assert/strict'
import { buildHandoff, sharedFiles } from './main.js'

const turn = (threadId, files, extra = {}) => ({
  threadId, title: 'Review', projectPath: '/work/shop', branch: 'feat/tax', agent: 'codex',
  time: Date.UTC(2026, 9, 20, 10, 4), status: 'done', files, ...extra,
})

test('shared files count distinct chats and stay within the project', () => {
  const turns = [
    turn('a', ['cart.js', 'test.js', 'index.js']),
    turn('a', ['cart.js', 'test.js', 'index.js']),
    turn('b', ['cart.js', 'test.js']),
    turn('c', ['test.js']),
    turn('d', ['index.js'], { projectPath: '/work/other' }),
  ]
  assert.deepEqual(sharedFiles(turns), [
    { path: 'test.js', projectPath: '/work/shop', threadIds: ['a', 'b', 'c'] },
    { path: 'cart.js', projectPath: '/work/shop', threadIds: ['a', 'b'] },
  ])
})

test('unknown projects and empty targets do not produce spurious matches', () => {
  assert.deepEqual(sharedFiles(['a', 'b'].flatMap(id => [
    turn(id, ['index.js'], { projectPath: '' }), turn(id, ['']),
  ])), [])
})

test('handoff is chronological, excludes raw tools and preserves input order', () => {
  const turns = [
    turn('b', ['cart.js'], { request: 'Check the tax', answer: 'Test passed.', tools: [{ target: 'PRIVATE' }] }),
    turn('a', [], { time: 0, status: 'error', request: 'Add a test' }),
  ]
  const result = buildHandoff(turns)
  assert.ok(result.indexOf('Add a test') < result.indexOf('Check the tax'))
  for (const field of ['2026-10-20 10:04:00 UTC', '/work/shop', 'feat/tax', 'Review', 'error', 'Test passed.', 'cart.js']) {
    assert.ok(result.includes(field))
  }
  assert.ok(!result.includes('PRIVATE'))
  assert.equal(turns[0].threadId, 'b')
  assert.equal(buildHandoff([]), '')
})

test('Markdown and HTML cannot escape quoted literal lines', () => {
  const text = '\n\n## FAKE\r\n<img>\n![image](url)\n```'
  const result = buildHandoff([turn('a', [text], { title: text, request: text, answer: text, branch: text })])
  assert.equal(result.split('\n').filter(line => line.includes('FAKE') && line.startsWith('>     ')).length, 5)
  assert.equal(result.match(/^## /gm).length, 1)
})

test('long handoffs retain recent turns, identify omissions and cap the total', () => {
  const turns = Array.from({ length: 100 }, (_, time) =>
    turn('a', Array(15).fill('test.js'), { request: 'Task ' + time, time, answer: 'x'.repeat(10000) }))
  const result = buildHandoff(turns)
  assert.ok(result.length <= 16000)
  assert.match(result, /earlier turns omitted/)
  assert.match(result, /Task 99/)
  assert.doesNotMatch(result, /Task 0/)
  assert.match(result, /\+7 more/)
})
