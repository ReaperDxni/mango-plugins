import test from 'node:test'
import assert from 'node:assert/strict'
import { reviewLinks, confirmSuggestions } from './src/comparisonLinks.ts'

function draft(id, name, kind = 'role', parent = '') {
  return { id, name, kind, parent }
}

function captured(id, name, kind, parent, managed = false) {
  return { ...draft(id, name, kind, parent), managed }
}

function pair(resourceId, discordId) {
  return { resourceId, discordId }
}

const host = '100000000000000001'
const guide = '100000000000000002'
const hall = '100000000000000003'
const lobby = '100000000000000004'
const other = '100000000000000005'
const category = pair('hall', hall)
const channel = pair('lobby', lobby)

test('review preserves valid identities across renames and moves and reports every stale reason', () => {
  const items = {
    draft: [draft('guide', 'Guide'), draft('hall', 'Hall', 'category'), draft('lobby', 'chat', 'text', 'hall'),
      draft('managed', 'Service'), draft('changed', 'Host'), draft('new', 'Guide')],
    observed: [captured(host, 'Host'), captured(guide, 'Guide'), captured(hall, 'Room', 'category'),
      captured(lobby, 'lobby', 'text'), captured(other, 'Service', 'role', '', true)],
  }
  const gone = '100000000000000006'
  const missing = '100000000000000007'
  const links = [pair('deleted', guide), channel, pair('removed', gone), pair('guide', missing),
    pair('managed', other), pair('changed', hall)]
  const { open, confirmed, stale } = reviewLinks(items, links)
  assert.deepEqual(confirmed, [{ ...items.draft[2], link: lobby, suggestion: undefined }])
  assert.deepEqual(open.map(row => [row.id, row.suggestion]), [['hall', undefined], ['new', undefined]])
  assert.deepEqual(stale, [
    { ...links[0], reason: 'Missing from draft', draftName: undefined, capturedName: 'Guide' },
    { ...links[2], reason: 'Missing from both draft and capture', draftName: undefined, capturedName: undefined },
    { ...links[3], reason: 'Missing from capture', draftName: 'Guide', capturedName: undefined },
    { ...links[4], reason: 'Managed by an integration', draftName: 'Service', capturedName: 'Service' },
    { ...links[5], reason: 'Item types no longer match', draftName: 'Host', capturedName: 'Room' },
  ])
  assert.deepEqual(confirmSuggestions(items, links, [pair('new', guide), pair('changed', host), category]), links)
})

test('only explicitly selected unique pairs are appended once without mutating inventory, links or selection', () => {
  const items = {
    draft: [draft('host', 'Host'), draft('guide', 'Guide'), draft('hall', 'Hall', 'category'),
      draft('chat', 'Chat', 'category')],
    observed: [captured(host, 'Host'), captured(guide, 'Guide'), captured(hall, 'Hall', 'category'),
      captured(lobby, 'Chat', 'category')],
  }
  const links = [pair('deleted', other), pair('guide', guide)]
  const selected = [category, pair('host', host), category, pair('chat', hall)]
  const original = structuredClone({ items, links, selected })
  assert.deepEqual(confirmSuggestions(items, links, []), links)
  const next = confirmSuggestions(items, links, selected)
  assert.deepEqual(next, [...links, pair('host', host), category])
  assert.deepEqual(confirmSuggestions(items, next, selected), next)
  assert.deepEqual({ items, links, selected }, original)
})

test('channels require a previously confirmed category and exact kind, name and parent', () => {
  const items = {
    draft: [draft('hall', 'Hall', 'category'), draft('lobby', 'lobby', 'text', 'hall')],
    observed: [captured(hall, 'Hall', 'category'), captured(lobby, 'lobby', 'text', hall),
      captured(guide, 'lobby', 'text'), captured(other, 'lobby', 'voice', hall),
      captured(host, 'Lobby', 'text', hall)],
  }
  assert.deepEqual(reviewLinks(items, []).open.map(row => row.suggestion), [hall, undefined])
  assert.deepEqual(confirmSuggestions(items, [], [category, channel]), [category])
  assert.deepEqual(confirmSuggestions(items, [category], [channel]), [category, channel])
  const stale = [pair('hall', guide)]
  assert.equal(reviewLinks(items, stale).open[0].suggestion, undefined)
  assert.deepEqual(confirmSuggestions(items, stale, [channel]), stale)
  assert.deepEqual(confirmSuggestions(items, [], [channel, pair('lobby', guide)]), [])
})

test('duplicate draft names competing for one target stay manual even if only one is selected', () => {
  const items = {
    draft: [draft('hall', 'Hall', 'category'), draft('lobby', 'chat', 'text', 'hall'),
      draft('another', 'chat', 'text', 'hall')],
    observed: [captured(hall, 'Hall', 'category'), captured(lobby, 'chat', 'text', hall),
      captured(other, 'archive', 'text', hall)],
  }
  assert.deepEqual(reviewLinks(items, [category]).open.map(row => row.suggestion), [undefined, undefined])
  assert.deepEqual(confirmSuggestions(items, [category], [channel]), [category])
  const resolved = [category, pair('another', other)]
  assert.deepEqual(confirmSuggestions(items, resolved, [channel]), [...resolved, channel])
})

test('duplicate capture names stay manual until one is occupied, integration roles are never eligible', () => {
  const items = {
    draft: [draft('host', 'Host'), draft('guide', 'Guide'), draft('service', 'Service')],
    observed: [captured(host, 'Host'), captured(guide, 'Host'), captured(other, 'Service', 'role', '', true)],
  }
  const selected = [pair('host', host), pair('service', other)]
  assert.deepEqual(confirmSuggestions(items, [], selected), [])
  const occupied = [pair('guide', guide)]
  assert.deepEqual(confirmSuggestions(items, occupied, selected), [...occupied, pair('host', host)])
  assert.deepEqual(confirmSuggestions(items, [pair('guide', host)], selected), [pair('guide', host)])
})

test('old selections do not follow changed IDs, disappearances, new ambiguities or managed roles', () => {
  const items = { draft: [draft('host', 'Host')], observed: [captured(host, 'Host')] }
  const selected = [pair('host', host)]
  assert.deepEqual(confirmSuggestions(items, [], selected), selected)
  const replacement = { ...items, observed: [captured(other, 'Host')] }
  assert.equal(reviewLinks(replacement, []).open[0].suggestion, other)
  assert.deepEqual(confirmSuggestions(replacement, [], selected), [])
  assert.deepEqual(confirmSuggestions(replacement, selected, [pair('host', other)]), selected)
  assert.deepEqual(confirmSuggestions({ ...items, draft: [] }, [], selected), [])
  assert.deepEqual(confirmSuggestions({ ...items, observed: [...items.observed, ...replacement.observed] }, [], selected), [])
  assert.deepEqual(confirmSuggestions({ ...items, observed: [captured(host, 'Host', 'role', '', true)] }, [], selected), [])
  assert.deepEqual(confirmSuggestions(undefined, [], selected), [])
})

test('same channel names in different categories are independent and a stale parent cannot enable a match', () => {
  const items = {
    draft: [draft('hall', 'Hall', 'category'), draft('lobby', 'chat', 'text', 'hall'),
      draft('annex', 'Hall', 'category'), draft('second', 'chat', 'text', 'annex')],
    observed: [captured(hall, 'Hall', 'category'), captured(lobby, 'chat', 'text', hall),
      captured(other, 'Annex', 'category'), captured(guide, 'chat', 'text', other)],
  }
  assert.deepEqual(confirmSuggestions(items, [], [category]), [])
  const links = [category, pair('annex', other)]
  const selected = [channel, pair('second', guide)]
  assert.deepEqual(confirmSuggestions(items, links, selected), [...links, ...selected])
  const changed = { ...items, draft: [draft('hall', 'Hall'), ...items.draft.slice(1)] }
  assert.deepEqual(confirmSuggestions(changed, links, selected), [...links, selected[1]])
})
