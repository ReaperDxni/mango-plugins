import { test } from 'node:test'
import assert from 'node:assert/strict'
import { preview, reviewOne } from './operator.mjs'
import { readReadinessSource } from './observe.ts'

const guild = '100000000000000001',
  bot = '100000000000000002',
  staff = '100000000000000003'
const category = '100000000000000004',
  channel = '100000000000000005',
  role = '100000000000000006'
const input = {
  guild,
  resource: 'chat',
  layout: JSON.stringify({
    version: 1,
    server: { name: 'Example', description: '' },
    roles: [{ id: 'member', name: 'Member' }],
    categories: [
      {
        id: 'start',
        name: 'Start',
        access: 'standard',
        roles: [],
        channels: [{ id: 'chat', name: 'lobby', type: 'text', slowmode: 5 }],
      },
    ],
  }),
  bindings: JSON.stringify({
    kind: 'discord-bindings',
    version: 1,
    guildId: guild,
    links: [
      { resourceId: 'start', discordId: category },
      { resourceId: 'chat', discordId: channel },
      { resourceId: 'member', discordId: role },
    ],
  }),
}
async function fixture() {
  const raw = {
    id: guild,
    name: 'Example',
    roles: [
      { id: guild, name: '@everyone', managed: false, position: 0, permissions: '0' },
      { id: staff, name: 'Bot', managed: true, position: 3, permissions: '8' },
      { id: role, name: 'Guest', managed: false, position: 1, permissions: '0' },
    ],
  }
  const reader = {
    get: async (path) => {
      if (path === '/users/@me') return { id: bot, bot: true, username: 'Example' }
      if (path === '/guilds/' + guild) return raw
      if (path === '/guilds/' + guild + '/members/' + bot)
        return { user: { id: bot, bot: true }, roles: [staff] }
      if (path === '/guilds/' + guild + '/channels')
        return [
          { id: category, guild_id: guild, type: 4, name: 'Start', position: 0, permission_overwrites: [] },
          {
            id: channel,
            guild_id: guild,
            type: 0,
            name: 'chat',
            position: 1,
            parent_id: category,
            topic: 'Existing',
            permission_overwrites: [{ id: '100000000000000099', type: 1, allow: '0', deny: '0' }],
          },
        ]
      assert.fail('Unexpected read')
    },
  }
  return readReadinessSource(reader, guild)
}
test('read-only captures minimize members, explicit changes omit permissions and untouched settings', async () => {
  const state = await fixture()
  assert(!JSON.stringify(state.observation).includes('100000000000000099'))
  assert.deepEqual(preview(input, state).after, { name: 'lobby', rate_limit_per_user: 5 })
  assert.deepEqual(preview({ ...input, resource: 'member' }, state).after, { name: 'Member' })
  assert.throws(() => preview({ ...input, resource: 'unbound' }, state))
  assert.throws(() => preview({ ...input, guild: bot }, state))
  state.roles[1].position = 1
  assert.throws(() => preview({ ...input, resource: 'member' }, state))
  state.roles[1].permissions = '0'
  assert.throws(() => preview(input, state))
})
test('cancelled, stale, expired and unbacked reviews never write', async () => {
  for (const kind of ['cancel', 'drift', 'file', 'expired', 'backup']) {
    const state = await fixture()
    let approved = false,
      writes = 0
    const task = reviewOne({
      files: async () => (kind === 'file' && approved ? { ...input, layout: input.layout + ' ' } : input),
      read: async () => {
        const fresh = structuredClone(state)
        if (approved && kind === 'drift') fresh.observation.state.roles[0].name = 'Changed'
        return fresh
      },
      confirm: async () => {
        approved = true
        return kind !== 'cancel'
      },
      now: () => (approved && kind === 'expired' ? 120001 : 0),
      patch: async () => {
        writes++
      },
      record: async () => {
        if (kind === 'backup') throw Error('Storage unavailable')
      },
    })
    if (kind === 'cancel') assert.equal(await task, 'Cancelled')
    else await assert.rejects(task)
    assert.equal(writes, 0)
  }
})
test('one approved write, backup, readback and uncertain result handling', async () => {
  for (const verify of [true, false]) {
    const state = await fixture(),
      events = []
    const task = reviewOne({
      read: async () => structuredClone(state),
      files: async () => input,
      confirm: async () => true,
      record: async (status) => events.push(status),
      patch: async (route, body) => {
        assert.equal(route, '/channels/' + channel)
        assert.deepEqual(body, { name: 'lobby', rate_limit_per_user: 5 })
        events.push('patch')
        if (verify) {
          state.observation.state.channels[1].name = 'lobby'
          state.observation.state.channels[1].settings.slowmode = 5
        }
      },
    })
    if (verify) assert.equal(await task, 'Verified')
    else await assert.rejects(task, /Unverified/)
    assert.deepEqual(events, ['pending', 'patch', verify ? 'verified' : 'unverified'])
  }
})

test('one-file review includes only the selected binding and parent and produces the same operator plan', async () => {
  const { packageReview, unpackReview } = await import(
    '../../plugins/discord-server-designer/src/reviewPackage.ts'
  )
  const config = JSON.parse(input.layout)
  const bindings = JSON.parse(input.bindings)
  const doc = packageReview(config, bindings, 'chat')
  const raw = JSON.stringify(doc)
  assert(!raw.includes('Member'))
  assert.equal(doc.bindings.links.length, 2)
  const source = await fixture()
  assert.deepEqual(preview(unpackReview(raw, guild), source), preview(input, source))
  assert.throws(() => unpackReview(raw, channel))
  assert.throws(() => unpackReview(JSON.stringify({ ...doc, token: 'example' }), guild))
  assert.throws(() => unpackReview(JSON.stringify({ ...doc, layout: config }), guild))
  assert.throws(() => unpackReview('{"resource":"chat",' + raw.slice(1), guild))
  assert.throws(() => packageReview(config, { ...bindings, links: bindings.links.slice(1) }, 'chat'))
})
