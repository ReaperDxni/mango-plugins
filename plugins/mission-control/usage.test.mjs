import test from 'node:test'
import assert from 'node:assert/strict'
import { usageBreakdown } from './main.js'

const chat = (id, projectPath, agent, model, ...items) => ({
  id, projectPath, agent, model, messages: items.map(usage => ({ usage })),
})

test('usage groups keep unpriced replies separate, including live turns and explicitly free turns', () => {
  const chats = [
    chat('1', '/one', 'claude', 'opus', { input: 20, costUsd: 1 }, { input: 10 }),
    chat('2', '/two', 'claude', 'opus', { output: 5, costUsd: 0 }),
    chat('3', '/one', 'codex', 'test', { output: 4 }),
  ]
  const live = new Map([['1', { input: 8, output: 2, costUsd: 0.5 }]])
  const usage = usageBreakdown(chats, [], live)
  assert.equal(usage.tokens, 49)
  assert.equal(usage.costUsd, 1.5)
  assert.deepEqual(usage.projects.get('/one'), { tokens: 44, unpriced: 14, costUsd: 1.5 })
  assert.deepEqual(usage.projects.get('/two'), { tokens: 5, unpriced: 0, costUsd: 0 })
  assert.deepEqual([...usage.models.values()], [
    { tokens: 45, unpriced: 10, costUsd: 1.5 },
    { tokens: 4, unpriced: 4, costUsd: null },
  ])
})

test('usage breakdown excludes archived, inactive and filtered projects without inventing costs', () => {
  const chats = [
    { ...chat('1', '/old', 'claude', 'x', { input: 50, costUsd: 12 }), archived: true },
    chat('2', '/hidden', 'claude', 'x', { input: 50, costUsd: 12 }),
    chat('3', '/empty', 'claude', 'x'),
    chat('4', '/shown', 'codex', 'x', { output: 2 }),
  ]
  const result = usageBreakdown(chats, ['/hidden'], new Map())
  assert.equal(result.tokens, 2)
  assert.equal(result.costUsd, null)
  assert.deepEqual([...result.projects.keys()], ['/shown'])
  assert.equal(result.models.size, 1)
})
