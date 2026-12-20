import test from 'node:test'
import assert from 'node:assert/strict'
import { createCheckpoint, previewRestore, validateCheckpoint } from './src/checkpoints.ts'
import { InputError } from './src/model.ts'
import { create } from './src/projects.ts'

function example() {
  return create('Planning', {
    version: 1,
    server: { name: 'Workshop', description: 'Sample' },
    roles: [{ id: 'r1', name: 'Host' }, { id: 'r2', name: 'Guest' }],
    categories: [
      {
        id: 'c1', name: 'Rooms', access: 'private', roles: ['r2', 'r1'],
        channels: [
          { id: 'ch1', name: 'chat', type: 'text', topic: 'News', slowmode: 0, nsfw: false },
          { id: 'ch2', name: 'chat', type: 'voice', userLimit: 5 },
        ],
      },
      { id: 'c2', name: 'Rooms', access: 'standard', roles: [], channels: [] },
    ],
  })
}

test('checkpoints contain only the named layout, timestamp and IDs and return independent copies', () => {
  const project = example()
  project.link = { path: 'example.json' }
  project.simulation = {}
  project.comparison = {}
  const saved = createCheckpoint(project, '  Before edits  ')
  assert.deepEqual(saved, {
    id: saved.id, projectId: project.id, name: 'Before edits',
    createdAt: new Date(saved.createdAt).toISOString(), config: example().config,
  })
  assert.notEqual(saved.id, createCheckpoint(project, saved.name).id)
  const checked = validateCheckpoint(saved, project.id)
  const preview = previewRestore(project, saved)
  assert.deepEqual(preview, { changes: [], config: saved.config })
  checked.config.categories[0].roles.reverse()
  preview.config.categories[0].channels[0].topic = 'Changed'
  assert.deepEqual(project.config, example().config)
  project.config.categories.length = 0
  assert.deepEqual(saved.config, example().config)
})

test('switching projects blocks a restore even for a duplicate with all the same resource IDs', () => {
  const project = example()
  const duplicate = create(project.name, project.config)
  const saved = createCheckpoint(project, 'Original')
  assert.throws(() => validateCheckpoint(saved, duplicate.id), /project/)
  assert.throws(() => previewRestore(duplicate, saved), /project/)
  project.name = 'Renamed project'
  assert.deepEqual(previewRestore(project, saved).changes, [])
})

test('rejects invalid names, envelopes, timestamps and configurations before restoration', () => {
  const project = example()
  const saved = createCheckpoint(project, 'Original')
  for (const name of ['', '   ', null, 'two\nlines', 'x'.repeat(101)])
    assert.throws(() => createCheckpoint(project, name), InputError)
  const invalid = structuredClone(saved.config)
  invalid.roles = []
  for (const value of [
    null, [], {}, { ...saved, name: ' ' }, { ...saved, id: '' }, { ...saved, projectId: null },
    { ...saved, createdAt: '2025-02-30T00:00:00.000Z' }, { ...saved, createdAt: 'invalid' },
    { ...saved, link: {} }, { ...saved, config: invalid }, { ...saved, config: { ...saved.config, version: 2 } },
  ]) {
    assert.throws(() => validateCheckpoint(value, project.id), InputError)
    assert.throws(() => previewRestore(project, value), InputError)
  }
  project.config = invalid
  assert.throws(() => createCheckpoint(project, 'Invalid'), InputError)
  assert.throws(() => previewRestore(project, saved), InputError)
})

test('previews changes from current draft to checkpoint without touching either input', () => {
  const project = example()
  const saved = createCheckpoint(project, 'Original')
  const { server, roles, categories } = project.config
  server.name = 'Current'
  server.description = ''
  roles.reverse()
  roles[0].name = 'Visitor'
  const [first, second] = categories
  categories.reverse()
  first.access = 'announcements'
  second.channels.push(first.channels.pop())
  first.channels[0].slowmode = 10
  const before = structuredClone({ project, saved })
  const { changes, config } = previewRestore(project, saved)
  assert.deepEqual({ project, saved }, before)
  assert.deepEqual(config, example().config)
  for (const expected of [
    /Rename server from Current to Workshop/, /Edit server description/,
    /Rename role .*Visitor.*r2.* to .*Guest/, /Move role .*r1.*position 1/,
    /Move category .*c1.*position 1/, /Change category .*c1.*access from Read only to Private/,
    /Move channel .*chat.*ch2.* to .*Rooms.*c1/, /Change channel .*chat.*ch1.*slowmode from 10 seconds to Off/,
  ]) assert.ok(changes.some((line) => expected.test(line)), changes.join('\n'))
})

test('restores deleted resources and removes same-name replacements by ID', () => {
  const project = example()
  const saved = createCheckpoint(project, 'Original')
  project.config.roles[0].id = 'replacement'
  project.config.categories[0].roles = ['r2', 'replacement']
  project.config.categories[0].channels[0].id = 'new-chat'
  project.config.categories.pop()
  const { config, changes } = previewRestore(project, saved)
  assert.deepEqual(config, example().config)
  assert.match(changes.join('\n'), /Remove role .*replacement/)
  assert.match(changes.join('\n'), /Add role .*r1/)
  assert.match(changes.join('\n'), /Change category .*c1.*selected roles from .*replacement.* to .*r1/)
  assert.match(changes.join('\n'), /Remove channel .*new-chat/)
  assert.match(changes.join('\n'), /Add channel .*ch1.* to “Rooms \(c1\)”/)
  assert.match(changes.join('\n'), /Add category .*c2/)
  assert.ok(!changes.some((line) => line.startsWith('Rename')))
})

test('shows opening and restricting a category and channel in both restore directions', () => {
  const project = example()
  const category = project.config.categories[0]
  const channel = category.channels[0]
  category.access = 'standard'
  category.roles = []
  delete channel.nsfw
  delete channel.slowmode
  const open = createCheckpoint(project, 'Open')
  category.access = 'private'
  category.roles = ['r2', 'r1']
  channel.nsfw = true
  channel.slowmode = 30
  const restricted = createCheckpoint(project, 'Restricted')

  const preview = previewRestore(project, open)
  assert.deepEqual(preview.config, open.config)
  assert.deepEqual(preview.changes, [
    'Change category “Rooms (c1)” access from Private to Public',
    'Change category “Rooms (c1)” selected roles from Guest (r2), Host (r1) to none',
    'Change channel “chat (ch1)” age restriction from On to Off',
    'Change channel “chat (ch1)” slowmode from 30 seconds to Off',
  ])
  project.config = preview.config
  assert.deepEqual(previewRestore(project, restricted).changes, [
    'Change category “Rooms (c1)” access from Public to Private',
    'Change category “Rooms (c1)” selected roles from none to Guest (r2), Host (r1)',
    'Change channel “chat (ch1)” age restriction from Off to On',
    'Change channel “chat (ch1)” slowmode from Off to 30 seconds',
  ])
})

test('keeps moved channel settings tied to IDs and distinguishes absent and inapplicable values', () => {
  const project = example()
  const saved = createCheckpoint(project, 'Original')
  const [first, second] = project.config.categories
  first.access = 'standard'
  delete first.channels[0].topic
  second.channels.push(first.channels.pop())
  delete second.channels[0].userLimit
  assert.deepEqual(previewRestore(project, saved).changes, [
    'Move channel “chat (ch2)” to “Rooms (c1)” (Private)',
    'Change category “Rooms (c1)” access from Public to Private',
    'Change category “Rooms (c1)” selected roles from Guest (r2), Host (r1) (inactive) to Guest (r2), Host (r1)',
    'Change channel “chat (ch1)” topic from None to "News"',
    'Change channel “chat (ch2)” user limit from Unlimited to 5',
  ])
  first.channels[0].type = 'voice'
  first.channels[0].userLimit = 12
  assert.deepEqual(previewRestore(project, saved).changes.filter((line) => line.includes('(ch1)')), [
    'Change channel “chat (ch1)” type from voice to text',
    'Change channel “chat (ch1)” user limit from 12 to Not applicable',
    'Change channel “chat (ch1)” topic from Not applicable to "News"',
  ])
})

test('equivalent defaults do not report changes or rewrite the saved configuration', () => {
  const project = example()
  const [text, voice] = project.config.categories[0].channels
  text.topic = ''
  voice.userLimit = 0
  const saved = createCheckpoint(project, 'Defaults')
  delete text.topic
  delete text.slowmode
  delete text.nsfw
  delete voice.userLimit
  assert.deepEqual(previewRestore(project, saved), { changes: [], config: saved.config })
})

test('deleted and moved channels show saved access for each same-name destination', () => {
  const project = example()
  const [privateRooms, publicRooms] = project.config.categories
  publicRooms.channels.push(privateRooms.channels.pop())
  project.config.categories.push({
    id: 'c3', name: 'Rooms', access: 'announcements', roles: ['r1'],
    channels: [{ id: 'ch3', name: 'chat', type: 'text' }],
  })
  const saved = createCheckpoint(project, 'Room access')
  const original = structuredClone(saved.config)
  const expected = [
    'channel “chat (ch1)” to “Rooms (c1)” (Private)',
    'channel “chat (ch2)” to “Rooms (c2)” (Public)',
    'channel “chat (ch3)” to “Rooms (c3)” (Read only)',
  ]
  privateRooms.access = 'standard'
  publicRooms.access = 'private'
  const channels = project.config.categories.map(category => category.channels.pop())
  project.config.categories.pop()
  const additions = previewRestore(project, saved)
  assert.deepEqual(additions.changes.filter(line => line.startsWith('Add channel')),
    expected.map(label => 'Add ' + label))
  assert.deepEqual(additions.config, original)

  publicRooms.channels.push(channels[0], channels[2])
  privateRooms.channels.push(channels[1])
  const moves = previewRestore(project, saved)
  assert.deepEqual(moves.changes.filter(line => line.startsWith('Move channel')),
    expected.map(label => 'Move ' + label))
  assert.deepEqual(moves.config, original)
  assert.deepEqual(saved.config, original)
  project.config = moves.config
  assert.deepEqual(previewRestore(project, saved).changes, [])
})
