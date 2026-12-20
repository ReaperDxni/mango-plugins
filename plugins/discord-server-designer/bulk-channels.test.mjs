import test from 'node:test'
import assert from 'node:assert/strict'
import { previewChannelChanges } from './src/bulkChannels.ts'
import { InputError, validate } from './src/model.ts'
import { create, session } from './src/projects.ts'
import { find } from './src/structure.ts'

function example() {
  return validate({
    version: 1,
    server: { name: 'Workshop', description: 'Sample layout' },
    roles: [{ id: 'host', name: 'Host' }],
    categories: [
      {
        id: 'start', name: 'Start', access: 'standard', roles: [],
        channels: [
          { id: 'first', name: 'news', type: 'announcement', topic: 'Updates' },
          { id: 'a', name: 'room', type: 'text', topic: 'Agenda' },
          { id: 'last', name: 'room', type: 'text' },
          { id: 'b', name: 'room', type: 'voice', userLimit: 5, nsfw: true },
        ],
      },
      {
        id: 'target', name: 'Team', access: 'private', roles: ['host'],
        channels: [
          { id: 'c', name: 'room', type: 'forum', topic: 'Plans', slowmode: 15 },
          { id: 'd', name: 'room', type: 'text', slowmode: 15, nsfw: true },
        ],
      },
      {
        id: 'end', name: 'End', access: 'standard', roles: [],
        channels: [{ id: 'e', name: 'room', type: 'stage', userLimit: 500 }],
      },
    ],
  })
}

test('moves only incoming channels in document order and preserves settings and references', () => {
  const input = example()
  const ids = Object.freeze(['e', 'c', 'b', 'a'])
  const { config, changedIds } = previewChannelChanges(input, ids, { categoryId: 'target' })
  assert.deepEqual(changedIds, ['a', 'b', 'e'])
  const expected = example()
  const [start, target, end] = expected.categories
  const [first, a, last, b] = start.channels
  start.channels = [first, last]
  target.channels.push(a, b, ...end.channels)
  end.channels = []
  assert.deepEqual(config, expected)
  assert.deepEqual(input, example())
})

test('combined move and settings preview makes one undoable and redoable edit', () => {
  const project = create('Workshop', example())
  const editor = session({}, { project, revision: 0 })
  const { config, changedIds } = previewChannelChanges(project.config, ['e', 'd', 'c', 'b', 'a'], {
    categoryId: 'target', slowmode: 15, nsfw: true,
  })
  assert.deepEqual(changedIds, ['a', 'b', 'c', 'e'])
  assert.deepEqual(config.categories[1].channels.map((ch) => ch.id), ['c', 'd', 'a', 'b', 'e'])
  for (const id of changedIds)
    assert.deepEqual(find(config, id).channel, { ...find(project.config, id).channel, slowmode: 15, nsfw: true })
  assert.equal(editor.canUndo, false)
  editor.change((draft) => Object.assign(draft, config))
  assert.deepEqual(editor.value.config, config)
  editor.undo()
  assert.deepEqual(editor.value.config, example())
  assert.equal(editor.canUndo, false)
  editor.redo()
  assert.deepEqual(editor.value.config, config)
  assert.equal(editor.canRedo, false)
})

test('no-op previews are independent and preserve implicit and explicit defaults', () => {
  const input = example()
  Object.assign(find(input, 'last').channel, { nsfw: false, slowmode: 0 })
  for (const changes of [{}, { categoryId: 'start', slowmode: 0, nsfw: false }]) {
    const result = previewChannelChanges(input, ['last', 'a'], changes)
    assert.deepEqual(result, { config: input, changedIds: [] })
    result.config.categories[1].roles.length = 0
    find(result.config, 'a').channel.topic = 'Changed'
    assert.deepEqual(input.categories[1].roles, ['host'])
    assert.equal(find(input, 'a').channel.topic, 'Agenda')
  }
})

test('settings alone can reset nondefaults without moving or touching same-name channels', () => {
  const { config, changedIds } = previewChannelChanges(example(), ['c', 'a', 'b'], { slowmode: 0, nsfw: false })
  assert.deepEqual(changedIds, ['b', 'c'])
  const expected = example()
  find(expected, 'b').channel.nsfw = false
  find(expected, 'c').channel.slowmode = 0
  assert.deepEqual(config, expected)
})

function rejects(input, ids, changes, message) {
  const before = structuredClone(input)
  assert.throws(() => previewChannelChanges(input, ids, changes), (error) => {
    assert.ok(error instanceof InputError)
    assert.match(error.message, message)
    return true
  })
  assert.deepEqual(input, before)
}

test('invalid selections, destinations and settings fail without modifying the input', () => {
  const input = example()
  rejects(input, [], {}, /at least one/)
  rejects(input, ['a', 'a'], {}, /only once/)
  for (const id of ['missing', 'host', 'start'])
    rejects(input, ['a', id], { categoryId: 'target', nsfw: true }, /existing channels/)
  for (const categoryId of ['missing', '', 'a', 'host', null])
    rejects(input, ['a'], { categoryId }, /category/)
  for (const slowmode of [-1, 21601, 1.5, NaN, Infinity, '0', null])
    rejects(input, ['a'], { slowmode }, /Slowmode/)
  for (const nsfw of [0, 'false', null])
    rejects(input, ['a'], { nsfw }, /true or false/)
})

test('only incoming channels count against remaining capacity', () => {
  const input = example()
  const target = input.categories[1]
  while (target.channels.length < 49)
    target.channels.push({ id: 'extra' + target.channels.length, name: 'room', type: 'text' })
  const changes = { categoryId: target.id, slowmode: 21600 }
  const { config } = previewChannelChanges(input, ['c', 'a'], changes)
  assert.equal(config.categories[1].channels.length, 50)
  assert.equal(find(config, 'a').channel.slowmode, 21600)
  rejects(input, ['c', 'a', 'b'], changes, /50 channels/)
})
