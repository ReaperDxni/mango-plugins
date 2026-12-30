// Maintainer-only interoperability check. Load code only from a trusted checkout.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { practiceSession } from './engine/practice-session.ts'
import { parse, format } from './src/model.ts'
import { setup, styles, templates } from './src/setups.ts'
import { prepareSetup } from './src/setupCopy.ts'
import { reviewStyle, serverStyles } from './src/serverStyles.ts'
import { setupIssues } from './src/setupIssues.ts'
import { catalog } from './src/studio.ts'

if (!process.argv[2])
  throw Error('Provide the path to a trusted CC Discord Bot checkout with dependencies installed.')
const load = (path) => import(pathToFileURL(resolve(process.argv[2], path)).href)
const { practiceSession: ccSession } = await load('apps/cc-bot/src/practice-session.ts')
const { parseConfig, serialize } = await load('packages/discord-core/src/schema.ts')
const { simulate, matrix } = await load('packages/discord-core/src/simulator.ts')
const { liveBlocker, assertLiveCompatible } = await load('packages/discord-core/src/compatibility.ts')
const { parseMessages } = await load('packages/discord-community/src/message-catalog.ts')
let accepted = 0,
  total = 0
for (const template of templates.slice(1)) {
  for (const style of styles) {
    const draft = setup('Workshop', template, style)
    const ccLayout = parseConfig(format(draft))
    assert.deepEqual(parse(serialize(ccLayout)), draft)
    const issue = liveBlocker(ccLayout)
    assert.equal(Boolean(issue), setupIssues(draft).length > 0, template + ' ' + style)
    if (!issue) accepted++
    const { copy } = prepareSetup(draft)
    assert.ok(copy, template + ' ' + style)
    const prepared = parseConfig(format(copy))
    assertLiveCompatible(prepared)
    assert.deepEqual(parse(serialize(prepared)), copy)
    const original = await simulate(ccLayout)
    const adapted = await simulate(prepared)
    assert.deepEqual(
      matrix(adapted.state).map((row) => row.access),
      matrix(original.state).map((row) => row.access),
    )
    assert.equal(adapted.created, original.created)
    assert.equal(adapted.remaining, 0)
    total++
  }
}
console.log(total, 'V1 layouts round trip unchanged.', accepted, 'also pass the CC creation check.')

console.log(
  total,
  'setup copies pass CC creation checks with unchanged simulated category access and a clean second pass.',
)

let restyled = 0
for (const template of templates.slice(1)) {
  const source = setup('Workshop', template, 'Framed')
  const ids = source.categories.map((cat) => cat.id)
  for (const style of serverStyles) {
    const { next } = reviewStyle(source, style, { ids, categories: true, channels: true, replace: true })
    assert.deepEqual(parse(serialize(parseConfig(format(next)))), next)
    const { copy } = prepareSetup(next)
    assert.ok(copy)
    assertLiveCompatible(parseConfig(format(copy)))
    restyled++
  }
}
console.log(restyled, 'paired server styles round trip with compatible setup copies.')

const layout = setup('Workshop', 'Minimal', 'Plain')
const { value } = catalog(layout, {
  roles: [],
  messages: [
    {
      id: 'help',
      channelId: layout.categories[0].channels[0].id,
      content: 'Hello {member}',
      title: 'Help',
      description: 'Welcome to {server}!',
      color: '#1177ee',
      footer: '',
      fields: [{ name: 'Rules', value: 'Respect other members.' }],
    },
  ],
})
assert.deepEqual(parseMessages(JSON.stringify(value)), JSON.parse(JSON.stringify(value)))
console.log('CC accepts the exported message and embed catalog.')

const profiles = ['helper', 'sample', 'guest'].map((id, rank) => ({
  id,
  rank,
  staff: rank === 0,
  enrolled: false,
  protected: false,
  timedOut: false,
  roleIds: [],
}))
const original = practiceSession('Workshop', profiles)
original.applications.submit('guest', { availability: 'Any', motivation: 'Example' })
const cc = ccSession('Workshop', profiles, original.progress.serialize())
const ticket = cc.tickets.open('guest', { category: 'Support', subject: 'Help', message: 'A test question' })
cc.tickets.act('helper', ticket, { type: 'claim' })
const id = cc.cases.report('guest', 'sample', 'A test report')
cc.cases.claim('helper', id)
cc.cases.investigate('helper', id, 'A test note')
cc.cases.resolve('helper', id, { type: 'warning', reason: 'A test warning' })
cc.cases.appeal('sample', id, 'A test appeal')
const source = cc.progress.serialize()
const restored = practiceSession(
  'Workshop',
  profiles,
  source,
  undefined,
  undefined,
  undefined,
  undefined,
  undefined,
  undefined,
  true,
)
assert.equal(restored.progress.serialize(), source)
assert.equal(restored.applications.list('guest').length, 1)
assert.throws(() => restored.applications.withdraw('guest', 1), /retired/)
restored.cases.reviewAppeal('helper', id, { type: 'upheld', reason: 'Example decision' })
const result = restored.progress.serialize()
assert.equal(ccSession('Workshop', profiles, result).progress.serialize(), result)
console.log('Tickets, moderation, appeal review and archived applications round trip.')
