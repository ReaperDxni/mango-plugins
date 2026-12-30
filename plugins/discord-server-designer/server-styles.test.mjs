import test from 'node:test'
import assert from 'node:assert/strict'
import { checkedLibrary, parseLibrary, parseStyle, reviewStyle, serverStyles } from './src/serverStyles.ts'
import { setup, styles, templates } from './src/setups.ts'
import { format, parse } from './src/model.ts'
import { prepareSetup } from './src/setupCopy.ts'
import { assertLiveCompatible } from './engine/core/compatibility.ts'

const preset = (name) => serverStyles.find((item) => item.name === name)
const plain = preset('Plain')
const all = (config) => ({
  ids: config.categories.map((c) => c.id),
  categories: true,
  channels: true,
  replace: true,
})
function structure(config) {
  const copy = structuredClone(config)
  for (const c of copy.categories) {
    delete c.name
    for (const ch of c.channels) delete ch.name
  }
  return copy
}
test('every starter supports all matched styles, replacement and a validated setup copy', () => {
  assert.deepEqual(serverStyles.map((s) => s.name).sort(), [...styles].sort())
  for (const template of templates.slice(1)) {
    const source = setup('Sample', template, 'Plain')
    const original = format(source)
    let current = source
    for (const item of serverStyles) {
      const { next } = reviewStyle(current, item, all(current))
      assert.deepEqual(structure(next), structure(source))
      assert.deepEqual(parse(format(next)), next)
      const repeated = reviewStyle(next, item, all(next))
      assert.deepEqual(repeated.next, next, item.name)
      assert.equal(repeated.channels + repeated.categories, 0)
      const { copy, blocked } = prepareSetup(next)
      assert.deepEqual(blocked, [])
      assertLiveCompatible(copy)
      current = next
    }
    assert.equal(format(source), original)
    for (const [i, cat] of current.categories.entries()) {
      assert.equal(cat.name, source.categories[i].name.toUpperCase())
      assert.deepEqual(cat.channels, source.categories[i].channels)
    }
  }
})
test('selected headings and channels are independent and numbering uses actual positions', () => {
  const source = setup('Sample', 'Community', 'Symbols')
  const community = source.categories[1]
  const voice = source.categories[2]
  const scope = { ...all(source), ids: [voice.id, community.id] }
  const { next, categories, channels } = reviewStyle(source, preset('Index'), scope)
  assert.equal(categories, 2)
  assert.equal(channels, 7)
  assert.deepEqual(next.categories[0], source.categories[0])
  assert.deepEqual(next.categories[3], source.categories[3])
  assert.equal(next.categories[1].name, '02  /  COMMUNITY')
  assert.equal(next.categories[2].name, '03  /  VOICE CHANNELS')
  assert.equal(next.categories[1].channels[0].name, '01 ﹒ general')
  assert.equal(next.categories[2].channels[0].name, '01 ﹒ Lounge')
  const heading = reviewStyle(source, preset('Garden'), { ...scope, channels: false, replace: false })
  assert.equal(heading.next.categories[1].name, '❀  ◇ Community  ❀')
  assert.deepEqual(heading.next.categories[1].channels, community.channels)
  const row = reviewStyle(source, preset('Emoji'), { ...scope, categories: false })
  assert.equal(row.next.categories[1].name, community.name)
  assert.equal(row.next.categories[1].channels[0].name, '💬┃general')
  assert.throws(() => reviewStyle(source, plain, { ...scope, ids: ['unknown'] }), /existing category/)
  assert.throws(
    () => reviewStyle(source, plain, { ...scope, ids: [voice.id, voice.id] }),
    /existing category/,
  )
})
test('custom styles match literal punctuation, support German labels and can be removed explicitly', () => {
  const config = setup('Sample', 'Community', 'Framed')
  config.categories[0].name = 'Ankommen'
  config.categories[0].channels[0].name = 'Neuigkeiten'
  config.categories[1].channels[0].name = '9 Leben'
  config.categories[2].name = 'Sprachkanäle'
  const style = {
    ...plain,
    categoryPattern: '[{icon}] .* {name} + ($)',
    channelPattern: '{n}{name} | {icon}',
  }
  const { next } = reviewStyle(config, style, all(config))
  assert.equal(next.categories[0].name, '[🧭] .* Ankommen + ($)')
  assert.equal(next.categories[0].channels[0].name, '01Neuigkeiten | 📢')
  assert.equal(next.categories[2].name, '[🔊] .* Sprachkanäle + ($)')
  assert.equal(next.categories[3].name, '[🔒] .* STAFF + ($)')
  assert.deepEqual(reviewStyle(next, style, all(next)).next, next)
  const restored = reviewStyle(next, plain, { ...all(next), previous: style })
  assert.deepEqual(restored.next, reviewStyle(config, plain, all(config)).next)
  assert.deepEqual(reviewStyle(next, plain, all(next)).next, next)
})
test('overlong names invalidate the complete preview and collisions are scoped to sibling names', () => {
  const config = setup('Sample', 'Community', 'Plain')
  const last = config.categories.at(-1).channels.at(-1)
  last.name = 'x'.repeat(100)
  const original = format(config)
  assert.throws(() => reviewStyle(config, preset('Garden'), all(config)), /100 characters/)
  assert.equal(format(config), original)
  last.name = 'welcome'
  const style = { ...plain, channelCase: 'kebab-case' }
  assert.equal(reviewStyle(config, style, all(config)).collisions, 0)
  config.categories[0].channels[1].name = '【💬】WELCOME'
  assert.equal(reviewStyle(config, style, all(config)).collisions, 1)
})
test('portable styles and local libraries accept only bounded versioned formatting data', () => {
  const source = JSON.stringify(plain)
  assert.deepEqual(parseStyle(source), plain)
  assert.deepEqual(parseLibrary(JSON.stringify(serverStyles)), serverStyles)
  for (const extra of [
    { version: 2 },
    { name: ' ' },
    { name: 'x'.repeat(49) },
    { name: 'x\n' },
    { name: 'x\u202e' },
    { name: '\udfff' },
    { roles: [] },
    { channelCase: 'no' },
    { categoryPattern: '{name}\t' },
    { channelPattern: '{name}{name}' },
    { categoryPattern: '{icon}' },
    { channelPattern: '{n}{n}{name}' },
    { channelPattern: '{icon}{name}{icon}' },
    { channelPattern: '{unknown}{name}' },
  ])
    assert.throws(() => parseStyle(JSON.stringify({ ...plain, ...extra })))
  assert.throws(() => parseStyle('{"name":"Other",' + source.slice(1)))
  assert.throws(() => parseStyle(' '.repeat(8192) + source), /8 KiB/)
  assert.throws(() => parseLibrary('{}'))
  assert.throws(
    () =>
      checkedLibrary([
        { ...plain, name: 'Café' },
        { ...plain, name: 'CAFE\u0301' },
      ]),
    /already saved/,
  )
  const many = Array.from({ length: 32 }, (_, i) => ({ ...plain, name: 'Style ' + i }))
  assert.equal(checkedLibrary(many).length, 32)
  assert.throws(() => checkedLibrary([...many, plain]), /32/)
})

test('numbered custom styles match existing labels in the channel editors and at three-digit category positions', async () => {
  const { previewChannelChanges } = await import('./src/bulkChannels.ts')
  const { missingIdeas } = await import('./src/channelSets.ts')
  const source = setup('Sample', 'Minimal', 'Plain')
  const category = source.categories[0]
  category.channels[0].name = '01・💬・general'
  const naming = { style: 'Custom', pattern: '{n}・{icon}・{name}', strip: true }
  assert.deepEqual(missingIdeas(['general', 'welcome'], '', category, 'text', naming), ['welcome'])
  assert.deepEqual(previewChannelChanges(source, [category.channels[0].id], { naming }).changedIds, [])
  source.categories = Array.from({ length: 105 }, (_, i) => ({
    ...category,
    id: 'cat_' + i,
    channels: [],
    name: '9 Test',
  }))
  const style = { ...plain, categoryPattern: '{n}{name}' }
  const { next } = reviewStyle(source, style, all(source))
  assert.equal(next.categories[99].name, '1009 Test')
  assert.deepEqual(reviewStyle(next, style, all(next)).next, next)
})
