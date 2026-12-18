import test from 'node:test'
import assert from 'node:assert/strict'
import { format, parse, toLegacy, validate, legacyIssues } from './src/model.ts'
import { create, session, starter } from './src/projects.ts'
import { duplicate, move, remove, warnings } from './src/structure.ts'

const old = {
  roles: ['Host', 'Visitor'],
  categories: [
    { name: 'Bulletin', access: 'announcements', roles: ['Host'], text: ['events'] },
    { name: 'Open', access: 'standard', text: ['questions'], voice: ['Cafe'] },
    { name: 'Backstage', access: 'private', roles: ['Host'], text: ['planning'], voice: ['Meeting'] },
  ],
}
const read = () => parse(JSON.stringify(old))
test('migrates role names to references, preserves all supported legacy features', () => {
  const config = read()
  assert.deepEqual(config.categories[2].roles, [config.roles[0].id])
  assert.deepEqual(JSON.parse(toLegacy(config)), old)
  assert.deepEqual(parse(format(config)), config)
  assert.equal(format(parse(format(config))), format(config))
})
test('modern settings and channel ordering cannot silently disappear', () => {
  const config = read()
  config.categories[1].channels.reverse()
  config.categories[0].channels[0].type = 'forum'
  config.categories[2].channels[1].userLimit = 4
  assert.equal(legacyIssues(config).length, 3)
  assert.throws(() => toLegacy(config), /Legacy JSON cannot/)
  assert.deepEqual(parse(format(config)), config)
})
test('rejects invalid input and unsupported versions, properties and references', () => {
  for (const text of [
    '{}',
    'null',
    '[',
    '{"version":2}',
    '{"roles":[],"categories":[],"__proto__":{}}',
    '{"roles":[],"roles":[],"categories":[]}',
    '{"roles":[],"rol\\u0065s":[],"categories":[]}',
    ' '.repeat(1500001),
  ]) {
    assert.throws(() => parse(text))
  }
  for (const change of [
    (c) => (c.roles[0].name = '@everyone'),
    (c) => (c.roles[0].id = c.categories[0].id),
    (c) => c.categories[0].roles.push('gone'),
    (c) => (c.categories[0].name = ' '),
    (c) => (c.categories[0].channels[0].type = 'unknown'),
    (c) => (c.categories[0].channels[0].topic = 'a'.repeat(1025)),
    (c) => (c.categories[0].channels[0].slowmode = 21601),
    (c) => (c.categories[0].channels[0].userLimit = 1),
    (c) => (c.categories[1].channels[1].userLimit = 100),
    (c) => (c.categories[0].channels[0].nsfw = 'false'),
    (c) => (c.categories[0].channels = Array(51).fill({})),
    (c) => (c.server.token = 'forbidden'),
  ]) {
    const c = read()
    change(c)
    assert.throws(() => validate(c))
  }
  assert.throws(() => parse(JSON.stringify({ ...old, roles: [] })), /unknown role/)
})
test('move and rename keep IDs, duplication renews nested IDs and removal clears references', () => {
  const c = read()
  const ch = c.categories[1].channels[0]
  ch.name = 'ask'
  move(c, ch.id, c.categories[0].id, 0)
  assert.equal(c.categories[0].channels[0].id, ch.id)
  duplicate(c, c.categories[0].id)
  assert.notEqual(c.categories.at(-1).channels[0].id, ch.id)
  remove(c, c.roles[0].id)
  assert.ok(warnings(validate(c)).some((x) => x.includes('no roles')))
})
test('separate projects isolate changes and history, failed edits are atomic', () => {
  const original = read()
  const a = session({}, { project: create('A', original), revision: 0 })
  const b = session({}, { project: create('B', original), revision: 0 })
  assert.notEqual(a.value.id, b.value.id)
  a.change((c) => (c.server.name = 'Changed'))
  assert.throws(() => a.change((c) => (c.server.name = '')))
  assert.equal(a.value.config.server.name, 'Changed')
  a.undo()
  assert.deepEqual(a.value.config, original)
  a.redo()
  assert.equal(a.value.config.server.name, 'Changed')
  assert.equal(b.canUndo, false)
  assert.deepEqual(b.value.config, original)
})
test('serializes saves against the last committed revision, including after a conflict', async () => {
  const seen = []
  const store = {
    async save(project, rev) {
      seen.push([project.config.server.name, rev])
      if (seen.length === 2) throw Error('conflict')
      return rev + 1
    },
  }
  const s = session(store, { project: create('Name', starter('One', 'Minimal')), revision: 3 })
  const first = s.save()
  s.change((c) => (c.server.name = 'Two'))
  const second = s.save()
  await first
  await assert.rejects(second, /conflict/)
  await s.save()
  assert.deepEqual(seen, [
    ['One', 3],
    ['Two', 4],
    ['Two', 4],
  ])
})
