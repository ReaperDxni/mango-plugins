import test from 'node:test'
import assert from 'node:assert/strict'
import { filterChanges } from './src/comparisonFilters.ts'

function change(kind, action, resourceId, name, reason) {
  return { kind, action, resourceId, name, reason, risk: action === 'conflict' ? 'blocked' : 'review',
    before: null, after: null, dependsOn: [] }
}

const changes = [
  change('role', 'create', 'r1', 'Host', 'No binding exists.'),
  change('text', 'rename', 'Chat_A', 'Lounge', 'Different name.'),
  change('category', 'permissions', 'c1', 'Sessions', 'Access rules differ.'),
  change('text', 'permissions', 'Chat_A', 'Lounge', 'Access rules differ.'),
  change('voice', 'move', 'v1', 'Booth', 'Parent changed.'),
  change('announcement', 'reorder', 'a1', 'News', 'Relative order changed.'),
  change('forum', 'settings', 'f1', 'Topics', 'Channel settings differ.'),
  change('stage', 'conflict', 's1', 'Shows', 'Unmanaged name collision.'),
  change('capacity', 'conflict', 'c1', 'Sessions', 'Would exceed 50 children.'),
  change('text', 'permissions', 'Chat_B', 'Help', 'Access rules differ.'),
]

test('counts every change in plan order, including repeated resources and capacity conflicts', () => {
  const result = filterChanges(changes)
  assert.deepEqual(result.changes, changes)
  assert.equal(result.total, 10)
  assert.equal(result.matched, 10)
  const one = { total: 1, matched: 1 }
  const three = { total: 3, matched: 3 }
  assert.deepEqual(result.byKind, {
    role: one, category: one, text: three, voice: one, announcement: one, forum: one, stage: one, capacity: one,
  })
  assert.deepEqual(result.byAction, {
    create: one, rename: one, permissions: three, move: one, reorder: one, settings: one,
    conflict: { total: 2, matched: 2 },
  })
})

test('filters each resource type and action independently', () => {
  for (const key of ['kind', 'action']) {
    for (const value of new Set(changes.map(item => item[key]))) {
      const expected = changes.filter(item => item[key] === value)
      const result = filterChanges(changes, { [key]: value })
      assert.deepEqual(result.changes, expected)
      assert.equal(result.matched, expected.length)
    }
  }
})

test('search trims and ignores case in names, resource IDs and reasons', () => {
  for (const query of ['  oUNGe ', '\tCHAT_a\n']) {
    assert.deepEqual(filterChanges(changes, { query }).changes, [changes[1], changes[3]])
  }
  assert.deepEqual(filterChanges(changes, { query: '  EXCEED 50 ' }).changes, [changes[8]])
})

test('combines all filters and reports totals even for groups with no matches', () => {
  const result = filterChanges(changes, { kind: 'text', action: 'permissions', query: 'Lounge' })
  assert.deepEqual(result.changes, [changes[3]])
  assert.deepEqual(filterChanges(changes, { kind: 'text', action: 'permissions', query: 'access' }).changes,
    [changes[3], changes[9]])
  assert.equal(result.total, 10)
  assert.equal(result.matched, 1)
  const none = { total: 1, matched: 0 }
  const single = { total: 3, matched: 1 }
  assert.deepEqual(result.byKind, {
    role: none, category: none, text: single, voice: none, announcement: none, forum: none, stage: none, capacity: none,
  })
  assert.deepEqual(result.byAction, {
    create: none, rename: none, permissions: single, move: none, reorder: none, settings: none,
    conflict: { total: 2, matched: 0 },
  })
})

test('empty results and reset keep inputs and earlier counts intact', () => {
  const original = structuredClone(changes)
  const filters = Object.freeze({ kind: 'capacity', action: 'create', query: ' Sessions ' })
  const empty = filterChanges(changes, filters)
  assert.deepEqual(empty.changes, [])
  assert.equal(empty.total, 10)
  assert.equal(empty.matched, 0)
  assert.deepEqual(filterChanges(changes, { kind: '', action: '', query: '  ' }), filterChanges(original))
  assert.deepEqual(empty.byKind.capacity, { total: 1, matched: 0 })
  assert.deepEqual(changes, original)
  assert.deepEqual(filterChanges([], filters), { changes: [], total: 0, matched: 0, byKind: {}, byAction: {} })
})

test('renames match both captured and draft names', () => {
  const rename = { ...changes[1], before: 'old-lobby', after: 'Lounge' }
  for (const query of [' OLD-Lobby ', 'lounge']) {
    const result = filterChanges([rename], { query })
    assert.deepEqual(result.changes, [rename])
    assert.equal(result.matched, 1)
  }
})
