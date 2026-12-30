import test from 'node:test'
import assert from 'node:assert/strict'
import { designPrompt, readReply, prepareDesign } from './src/chatDesign.ts'
import { create, session, starter } from './src/projects.ts'
import { discordURL, guildId } from './src/discordLink.ts'
import { setup, templates, styles } from './src/setups.ts'
import { german } from './src/german.ts'
import { prepareSetup } from './src/setupCopy.ts'
import { assertLiveCompatible } from './engine/core/compatibility.ts'

const project = () => create('Workshop', starter('Workshop', 'Community'))
const guild = '123456789012345678'
const render = () => 'data:image/webp;base64,ZW1wdHk='
test('task-only prompts omit server data and shared outlines omit topics, descriptions, IDs and access', () => {
  const { config } = project()
  config.server.description = 'internal description'
  assert(!designPrompt('x', 'Build a concept').includes('Workshop'))
  const prompt = designPrompt('x', 'Build a concept', config)
  assert(prompt.includes('Workshop'))
  assert(prompt.includes('staff-chat'))
  for (const field of [
    config.server.description,
    config.categories[1].channels[0].topic,
    ...config.roles.map((r) => r.id),
    ...config.categories.map((c) => c.id),
  ])
    assert(!prompt.includes(field))
})
test('actions stage layout, messages and studio art together and can be reverted in one step', () => {
  const p = project()
  const before = structuredClone(p)
  const actions = [
    { op: 'role', name: 'Helpers', color: '#113355' },
    { op: 'category', name: 'Support', private: true, roles: ['Helpers'] },
    { op: 'channels', type: 'text', names: ['tickets', 'questions'], category: 'Support' },
    { op: 'rename', kind: 'channel', category: 'Support', from: 'questions', to: 'faq' },
    { op: 'topic', category: 'Support', channel: 'faq', text: 'Use this room' },
    { op: 'message', category: 'Support', channel: 'faq', text: 'Hello {member}' },
    { op: 'style', category: 'Support', style: 'Framed' },
    { op: 'art', scene: 'waves', sky: '#001122', glow: '#336677', accent: '#998877', target: 'both' },
  ]
  const next = prepareDesign(p, readReply(JSON.stringify({ request: 'x', actions }), 'x'), render)
  assert.deepEqual(p, before)
  const last = next.config.categories.at(-1)
  assert.equal(last.channels[1].name, '【📌】faq')
  assert.equal(last.channels[1].topic, 'Use this room')
  assert.deepEqual(last.roles, [next.config.roles.at(-1).id])
  assert.equal(next.studio.messages[0].channelId, last.channels[1].id)
  assert.equal(next.studio.banner, render())
  const s = session({}, { project: p, revision: 0 })
  s.proposal(next.config, next.studio)
  assert.deepEqual(s.value.config, next.config)
  s.undo()
  assert.deepEqual(s.value, { ...before, link: undefined })
  s.redo()
  assert.deepEqual(s.value.studio, next.studio)
})
test('unknown, oversized, malformed and misdirected agent output is rejected without partial edits', () => {
  const role = { op: 'role', name: 'Team' }
  const p = project(),
    before = structuredClone(p)
  for (const op of [
    { op: 'delete', name: 'Admin' },
    { op: 'shell', command: 'ignored' },
    { ...role, permissions: ['Administrator'] },
    { op: 'art', scene: 'summit', sky: '#ababab', glow: '#228899', accent: 'url(a)', target: 'icon' },
    { op: 'message', text: 'missing channel' },
  ]) {
    assert.throws(() => readReply(JSON.stringify({ request: 'ok', actions: [role, op] }), 'ok'))
  }
  const message = JSON.stringify({ request: 'ok', actions: [role] })
  assert.throws(() => readReply(message, 'other'))
  assert.throws(() => readReply('{"request":"ok",' + message.slice(1), 'ok'))
  assert.throws(() => readReply(message.repeat(10000), 'ok'))
  assert.throws(() =>
    prepareDesign(
      p,
      [role, { op: 'channels', type: 'text', names: ['general'], category: 'Community' }],
      render,
    ),
  )
  assert.throws(() =>
    prepareDesign(p, [role, { op: 'channels', type: 'text', names: ['a'], category: 'Missing' }], render),
  )
  assert.deepEqual(p, before)
})
test('German starter names preserve references and all 55 variants support CC setup copies', () => {
  for (const template of templates.slice(1))
    for (const style of styles) {
      const draft = setup('Kurs', template, style, (label) => german[label] ?? label)
      const { copy, blocked } = prepareSetup(draft)
      assert.deepEqual(blocked, [])
      assertLiveCompatible(copy)
    }
})
test('links accept only a guild ID or Discord URL and limit invitations to one server with zero extra permissions', () => {
  assert.equal(guildId(guild), guild)
  assert.equal(guildId('https://discord.com/channels/' + guild + '/' + guild + '/' + guild + '?a=123'), guild)
  const url = new URL(discordURL(guild, '123456789012345671'))
  assert.equal(url.origin, 'https://discord.com')
  assert.equal(url.searchParams.get('permissions'), '0')
  assert.equal(url.searchParams.get('guild_id'), guild)
  assert.equal(url.searchParams.get('disable_guild_select'), 'true')
  for (const text of [
    'https://discord.com.evil/channels/' + guild,
    'https://discord.com/channels/@me/' + guild,
    'https://discord.gg/example',
    '123',
    '18446744073709551616',
    'https://discord.com/channels/' + guild + '/abc',
  ])
    assert.throws(() => guildId(text))
  assert.throws(() => discordURL(guild, '123&permissions=8'))
})
