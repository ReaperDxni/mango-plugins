import test from 'node:test'
import assert from 'node:assert/strict'
import { format, parse } from './src/model.ts'
import { prepareSetup } from './src/setupCopy.ts'
import { setupIssues } from './src/setupIssues.ts'
import { setup, templates, styles } from './src/setups.ts'
import { assertLiveCompatible } from './engine/core/compatibility.ts'
import { matrix, simulate } from './engine/core/simulator.ts'

test('all starter styles have a separate, stable CC copy with intact IDs, order, references and access', async () => {
  let total = 0
  for (const template of templates.slice(1)) {
    for (const style of styles) {
      const draft = setup('Workshop', template, style)
      draft.server.description = 'Testing'
      const original = format(draft)
      const { copy, changes, blocked } = prepareSetup(draft)
      assert.deepEqual(blocked, [])
      assert.ok(copy)
      assert.notEqual(copy, draft)
      assertLiveCompatible(copy)
      assert.deepEqual(setupIssues(copy), [])
      assert.deepEqual(parse(format(copy)), copy)
      assert.deepEqual(prepareSetup(copy).changes, [])
      assert.deepEqual(copy.server, draft.server)
      assert.deepEqual(copy.roles, draft.roles)
      const structure = (layout) =>
        layout.categories.map(({ id, roles, access, channels }) => ({
          id,
          roles,
          access,
          channels: channels.map((c) => [c.id, c.type === 'announcement' ? 'text' : c.type]),
        }))
      assert.deepEqual(structure(copy), structure(draft))
      assert.equal(changes.filter((item) => item.toText).length, Number(template === 'Community'))
      assert.equal(changes.filter((item) => item.omitTopic).length, Number(template === 'Community'))
      if (!setupIssues(draft).length) assert.equal(format(copy), original)
      const before = await simulate(draft)
      const after = await simulate(copy)
      assert.equal(after.created, before.created)
      assert.equal(after.remaining, 0)
      assert.deepEqual(
        matrix(after.state).map((m) => m.access),
        matrix(before.state).map((m) => m.access),
      )
      assert.equal(format(draft), original)
      total++
    }
  }
  assert.equal(total, 55)
})

function withChannels(names) {
  const draft = setup('Example', 'Minimal', 'Plain')
  draft.categories[0].channels = names.map((name, i) => ({ id: 'key-' + i, name, type: 'text' }))
  return draft
}

test('German text uses readable slugs and distinct names without displacing already valid channels', () => {
  const draft = withChannels([
    '📢┃Ankündigungen',
    'ANKÜNDIGUNGEN',
    'ankuendigungen',
    'ankuendigungen-2',
    'Grüße & Café',
    '01 ﹒ Infos',
    'Vorträge',
    'Ü'.repeat(100),
    'ü'.repeat(100),
  ])
  draft.categories[0].channels.push({ id: 'quiet', type: 'voice', name: '【🔊】Rückzugsort' })
  const { copy } = prepareSetup(draft)
  assert.deepEqual(
    copy.categories[0].channels.map((c) => c.name),
    [
      'ankuendigungen-3',
      'ankuendigungen-4',
      'ankuendigungen',
      'ankuendigungen-2',
      'gruesse-cafe',
      '01-infos',
      'vortraege',
      'ue'.repeat(50),
      'ue'.repeat(49) + '-2',
      'Rückzugsort',
    ],
  )
})

test('copy names can be corrected by ID without leaking edits into other scopes or modifying the source', () => {
  const draft = withChannels(['📌', 'news', 'News', 'all'])
  draft.roles.push({ id: 'constructor', name: '🔐 Team' }, { id: 'r2', name: 'Team' })
  draft.categories[0].access = 'private'
  draft.categories[0].roles = ['constructor']
  draft.categories.push({
    id: 'more',
    name: 'Community',
    roles: [],
    access: 'standard',
    channels: [{ id: 'other', type: 'text', name: 'news' }],
  })
  const before = format(draft)
  const input = new Map()
  for (const name of ['', 'news', 'news-2', 'bad-', ' A', 'ä', 'a--b', 'a'.repeat(101)]) {
    input.set('key-0', name)
    const result = prepareSetup(draft, input)
    assert.equal(result.copy, undefined)
    assert.ok(result.changes.some((row) => row.problem))
  }
  input.set('key-0', 'news-desk')
  input.set('constructor', 'Support staff')
  input.set('other', 'ignored')
  const { copy } = prepareSetup(draft, input)
  assert.equal(copy.roles[0].name, 'Support staff')
  assert.deepEqual(copy.categories[0].roles, ['constructor'])
  assert.deepEqual(
    copy.categories.map((c) => c.name),
    ['Community', 'Community-2'],
  )
  assert.equal(copy.categories[1].channels[0].name, 'news')
  assert.equal(copy.categories[0].channels[0].name, 'news-desk')
  assert.equal(format(draft), before)
})

test('only the separate setup copy adapts announcements and omits topics', () => {
  const draft = withChannels(['📢┃Ankündigungen'])
  Object.assign(draft.categories[0].channels[0], { type: 'announcement', topic: 'Private draft text' })
  const { copy, changes } = prepareSetup(draft)
  assert.equal(changes.length, 1)
  assert.equal(changes[0].toText, true)
  assert.equal(changes[0].omitTopic, true)
  assert.doesNotMatch(JSON.stringify(changes), /Private draft text/)
  assert.deepEqual(copy.categories[0].channels[0], { id: 'key-0', name: 'ankuendigungen', type: 'text' })
  assert.equal(draft.categories[0].channels[0].topic, 'Private draft text')
  assert.equal(draft.categories[0].channels[0].type, 'announcement')
})

test('unsupported structures and protective settings never produce a partial export', () => {
  for (const channel of [
    { type: 'forum' },
    { type: 'stage' },
    { type: 'voice', userLimit: 7 },
    { nsfw: true },
    { slowmode: 15 },
    { type: 'announcement', topic: 'x', nsfw: true },
  ]) {
    const draft = withChannels(['news'])
    Object.assign(draft.categories[0].channels[0], channel)
    const before = format(draft)
    const review = prepareSetup(draft)
    assert.equal(review.copy, undefined)
    assert.equal(review.blocked[0].id, 'key-0')
    assert.equal(format(draft), before)
  }
  for (const mutate of [
    (d) => d.categories.splice(0),
    (d) => d.categories[0].channels.splice(0),
    (d) => {
      d.categories[0].access = 'private'
    },
    (d) => {
      d.roles.push({ id: 'role', name: 'Lead' })
      Object.assign(d.categories[0], { access: 'announcements', roles: ['role'] })
      d.categories[0].channels[0].type = 'voice'
    },
  ]) {
    const draft = withChannels(['news'])
    mutate(draft)
    assert.equal(prepareSetup(draft).copy, undefined)
    assert.ok(prepareSetup(draft).blocked.length)
  }
})
