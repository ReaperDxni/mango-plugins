import test from 'node:test'
import assert from 'node:assert/strict'
import { compareObservation, inventory, parseBindings, parseObservation } from './engine/core/observation.ts'
import { confirmSuggestions, reviewLinks } from './src/comparisonLinks.ts'
import { buildComparisonReport } from './src/comparisonReport.ts'

const id = n => String(100000000000000000n + BigInt(n))
const pair = (resourceId, n) => ({ resourceId, discordId: id(n) })
const role = (n, name) => ({ id: id(n), name, managed: false })
const channel = (n, name, type, fields) => ({ id: id(n), name, type, permission_overwrites: [], ...fields })

async function comparison() {
  const config = {
    version: 1, server: { name: 'SECRET_DRAFT', description: 'SECRET_DESCRIPTION' },
    roles: [{ id: 'guide', name: 'Guide' }, { id: 'writer', name: 'Writer' }],
    categories: [
      { id: 'hall', name: 'Hall', access: 'private', roles: ['writer'], channels: [
        { id: 'chat', name: 'chat', type: 'text', topic: 'SECRET_NEW', slowmode: 15 },
        { id: 'news', name: 'news', type: 'text', topic: 'SECRET_CREATED', nsfw: true },
      ] },
      { id: 'lounge', name: 'Lounge', access: 'standard', roles: [], channels: [] },
    ],
  }
  const observation = {
    version: 1, kind: 'discord-observation', guildId: id(99), name: 'SECRET_SERVER',
    approximateMembers: 987654, capturedAt: '2025-11-08T10:00:00.000Z',
    state: {
      guild: 'offline-guild', bot: 'offline-bot',
      roles: [role(1, 'Staff'), role(2, 'Staff'), role(3, 'Guide')],
      channels: [
        channel(4, 'Lounge', 4), channel(5, 'Hall', 4, { permission_overwrites: [
          { type: 0, id: id(1), allow: '1024', deny: '0' },
          { type: 0, id: id(2), allow: '0', deny: '2048' },
          { type: 1, id: 'member-27391', allow: '8', deny: '0' },
        ] }),
        channel(6, 'old-chat', 0, { parent_id: id(4), settings: { topic: 'SECRET_OLD', slowmode: 3 } }),
        channel(7, 'archive', 0, { settings: { topic: 'SECRET_ARCHIVE' } }),
      ],
    },
  }
  const links = [pair('hall', 5), pair('lounge', 4), pair('chat', 6)]
  const items = inventory(config, observation)
  const review = reviewLinks(items, links)
  const plan = await compareObservation(config, observation, {
    version: 1, kind: 'discord-bindings', guildId: observation.guildId, links,
  })
  return { plan, items, review }
}

test('both reports cover every difference, conflict, open suggestion and preserved item without changing inputs', async () => {
  const { plan, items, review } = await comparison()
  const original = structuredClone({ plan, items, review })
  const { markdown, json } = buildComparisonReport(plan, review, items)
  assert.deepEqual({ plan, items, review }, original)
  const report = JSON.parse(json)
  assert.equal(report.kind, 'discord-comparison-report')
  assert.equal(report.version, 1)
  assert.deepEqual(report.summary, {
    differences: plan.changes.length, changes: plan.changes.length - 1, conflicts: 1, blocked: true,
    openLinks: 3, unconfirmedSuggestions: 1, confirmedLinks: 3, preserved: 4,
  })
  assert.deepEqual(report.openLinks.map(row => [row.resourceId, row.unconfirmedSuggestionId]),
    [['guide', id(3)], ['writer', null], ['news', null]])
  assert.match(markdown, /## Open links[\s\S]*Guide.*Unconfirmed suggestion.*100000000000000003/)
  assert.match(markdown, /Writer.*No suggestion/)
  assert.match(markdown, /Confirmed links · 3/)
  assert.match(markdown, /## Conflicts[\s\S]*### conflict .*Guide/)
  assert.deepEqual(report.preserved, plan.unmanaged.map(({ id, name, kind }) => ({ id, name, kind })))
  for (const item of report.preserved) assert.ok(markdown.includes(item.id))
  const rows = [...report.changes, ...report.conflicts]
  assert.deepEqual([...new Set(rows.map(row => row.action))].sort(),
    ['conflict', 'create', 'move', 'permissions', 'rename', 'reorder', 'settings'])
  assert.equal(markdown.match(/^### /gm).length, plan.changes.length)
  for (const change of plan.changes) {
    const row = rows.find(row => row.action === change.action && row.resourceId === change.resourceId)
    assert.equal(row.reason, change.reason)
    assert.equal(row.risk, change.risk)
    for (const field of [row.name, row.kind, row.action, row.reason, row.risk, row.resourceId, row.before, row.after]) {
      assert.ok(field.length)
      for (const line of field.split('\n')) assert.ok(markdown.includes(line), line)
    }
  }
  const find = action => rows.find(row => row.action === action)
  assert.equal(find('rename').before, 'old-chat')
  assert.equal(find('rename').after, 'chat')
  assert.match(find('move').before, /Lounge/)
  assert.match(find('move').after, /Hall/)
  assert.match(find('reorder').before, /Lounge.*→ Hall/)
  assert.match(find('reorder').after, /Hall.*→ Lounge/)
  assert.match(find('settings').before, /3 seconds/)
  assert.match(find('settings').after, /15 seconds/)
  assert.match(find('conflict').before, /Guide · 100000000000000003/)
  assert.match(find('permissions').before, /Staff · Discord ID 100000000000000001 · Allow View Channel/)
  assert.match(find('permissions').before, /Staff · Discord ID 100000000000000002 · Deny Send Messages/)
  assert.match(find('permissions').after, /Writer · Draft ID writer · Allow View Channel/)
})

test('only report fields survive nested settings, member overrides and unrelated private data', async () => {
  const { plan, items, review } = await comparison()
  const privateFields = { workspacePath: '/private/SECRET_WORKSPACE', token: 'SECRET_TOKEN' }
  for (const record of [plan, ...plan.changes, ...review.open, ...plan.unmanaged, ...items.observed,
    ...plan.changes.filter(change => change.action === 'create').map(change => change.after)]) {
    Object.assign(record, privateFields)
  }
  for (const text of Object.values(buildComparisonReport(plan, review, items))) {
    assert.doesNotMatch(text, /SECRET_|member-27391|Administrator|987654|2025-11-08|100000000000000099/)
    assert.doesNotMatch(text, /discord-bindings|permission_overwrites|guildId|workspacePath|local-/)
    assert.match(text, /Member overrides omitted/)
    assert.match(text, /Topic changed · Content omitted/)
    assert.match(text, /Topic · Content omitted/)
    assert.match(text, /Age restricted · Yes/)
  }
})

test('confirmed links count without exporting binding pairs, including for an empty comparison', () => {
  const items = {
    draft: [{ id: 'stable', name: 'Stable', kind: 'role', parent: '' }],
    observed: [{ ...role(8, 'Stable'), kind: 'role', parent: '' }],
  }
  const plan = { changes: [], unmanaged: [], blocked: false }
  const { markdown, json } = buildComparisonReport(plan, reviewLinks(items, [pair('stable', 8)]), items)
  const report = JSON.parse(json)
  assert.equal(report.summary.confirmedLinks, 1)
  assert.equal(report.summary.differences, 0)
  assert.equal(report.summary.blocked, false)
  for (const key of ['changes', 'conflicts', 'openLinks', 'preserved']) assert.deepEqual(report[key], [])
  assert.doesNotMatch(markdown + json, /stable|100000000000000008/i)
  assert.match(markdown, /Differences from capture to draft · 0/)
  assert.equal(markdown.match(/^None$/gm).length, 4)
})

test('Markdown keeps embedded delimiters, links, tags and injected headings inside a single code span', () => {
  const name = '``` ![image](https://example.invalid) <b> | *bold*\r\n# Forged\u2028\u202e'
  const items = { draft: [{ id: 'test', name, kind: 'role', parent: '' }], observed: [] }
  const plan = { changes: [], unmanaged: [], blocked: false }
  const { markdown, json } = buildComparisonReport(plan, reviewLinks(items, []), items)
  assert.equal(JSON.parse(json).openLinks[0].name, name)
  assert.doesNotMatch(markdown, /^# Forged|[\r\u2028\u202e]/m)
  assert.ok(markdown.includes('```` ``` ![image](https://example.invalid) <b> | *bold*  # Forged   ````'))
})

test('topic-only edits remain visible alongside numeric capacity conflicts', () => {
  const items = { draft: [], observed: [] }
  const plan = {
    changes: [
      { action: 'settings', kind: 'text', resourceId: 'room', name: 'Room', risk: 'review',
        reason: 'Channel settings differ.', before: { topic: 'SECRET_BEFORE' }, after: { topic: 'SECRET_AFTER' },
        dependsOn: [] },
      { action: 'conflict', kind: 'capacity', resourceId: 'roles', name: 'roles', risk: 'blocked',
        reason: 'Preserving unrelated objects exceeds the scenario limit of 249.',
        before: 248, after: 251, dependsOn: [] },
    ],
    unmanaged: [], blocked: true,
  }
  const { markdown, json } = buildComparisonReport(plan, reviewLinks(items, []), items)
  for (const text of [markdown, json]) {
    assert.doesNotMatch(text, /SECRET_/)
    assert.equal(text.match(/Topic changed · Content omitted/g).length, 2)
    assert.match(text, /capacity[\s\S]*248[\s\S]*251/)
  }
})

test('permission targets distinguish a renamed linked role from a draft role sharing its Discord ID', async () => {
  const config = {
    version: 1, server: { name: 'Example', description: '' },
    roles: [{ id: 'owner', name: 'Owner' }, { id: id(1), name: 'Staff' }],
    categories: [{ id: 'hall', name: 'Hall', access: 'private', roles: ['owner', id(1)], channels: [] }],
  }
  const observation = {
    version: 1, kind: 'discord-observation', guildId: id(99), name: 'Example',
    approximateMembers: null, capturedAt: '2025-11-08T10:00:00.000Z',
    state: { guild: 'offline-guild', bot: 'offline-bot', roles: [role(1, 'Staff')],
      channels: [channel(2, 'Hall', 4, { permission_overwrites: [
        { type: 0, id: id(1), allow: '0', deny: '1024' },
      ] })] },
  }
  const links = [pair('owner', 1), pair('hall', 2)]
  const items = inventory(config, observation)
  const plan = await compareObservation(config, observation, {
    version: 1, kind: 'discord-bindings', guildId: observation.guildId, links,
  })
  const { markdown, json } = buildComparisonReport(plan, reviewLinks(items, links), items)
  const permission = JSON.parse(json).changes.find(row => row.action === 'permissions')
  for (const text of [markdown, permission.before]) {
    assert.ok(text.includes('Staff · Discord ID ' + id(1) + ' · Deny View Channel'))
  }
  for (const text of [markdown, permission.after]) {
    assert.ok(text.includes('Owner · Discord ID ' + id(1) + ' · Allow View Channel'))
    assert.ok(text.includes('Staff · Draft ID ' + id(1) + ' · Allow View Channel'))
  }
})

test('full capacity keeps all 749 identities across two manual confirmation rounds and a bindings import', async () => {
  const roles = Array.from({ length: 249 }, (_, n) => ({ id: 'team' + n, name: 'Team ' + n }))
  const categories = Array.from({ length: 10 }, (_, n) => ({
    id: 'group' + n, name: 'Group ' + n, access: 'standard', roles: [],
    channels: Array.from({ length: 49 }, (_, j) => ({
      id: 'room' + n + '-' + j, name: 'room-' + j, type: 'text', slowmode: 15,
    })),
  }))
  const config = { version: 1, server: { name: 'Workshop', description: '' }, roles, categories }
  const channels = categories.flatMap((group, n) => {
    const parent = 250 + n * 50
    return [channel(parent, group.name, 4), ...group.channels.map((ch, j) =>
      channel(parent + j + 1, ch.name, 0, { parent_id: id(parent) }))]
  })
  const observation = parseObservation(JSON.stringify({
    version: 1, kind: 'discord-observation', guildId: id(999), name: 'Workshop',
    approximateMembers: null, capturedAt: '2026-01-01T10:20:30.000Z',
    state: { guild: 'offline-guild', bot: 'offline-bot', roles: roles.map((r, n) => role(n, r.name)), channels },
  }))
  const original = structuredClone({ config, observation })
  const items = inventory(config, observation)
  const selected = items.draft.map((item, i) => ({ resourceId: item.id, discordId: items.observed[i].id }))
  const first = confirmSuggestions(items, [], selected)
  assert.equal(first.length, 259)
  const links = confirmSuggestions(items, first, selected)
  assert.equal(links.length, 749)
  const bindings = parseBindings(JSON.stringify({
    version: 1, kind: 'discord-bindings', guildId: observation.guildId, links,
  }, null, 2))
  const plan = await compareObservation(config, observation, bindings)
  const { markdown, json } = buildComparisonReport(plan, reviewLinks(items, bindings.links), items)
  assert.equal(markdown.match(/^### settings /gm)?.length, 490)
  assert.equal(JSON.parse(json).summary.confirmedLinks, 749)
  assert.deepEqual(JSON.parse(json).changes.map(row => row.resourceId),
    categories.flatMap(group => group.channels.map(ch => ch.id)))
  assert.deepEqual({ config, observation }, original)
})
