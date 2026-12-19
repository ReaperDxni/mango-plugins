import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readBotManagement } from './src/bot-management.ts'

const marker = 'discord-designer.json'
const bot = 'config/bot.json'
const server = 'config/server.json'
const community = 'config/community.json'
const options = { staffRoleIds: ['guide'], testerRoleId: 'tester' }
const enabled = JSON.stringify({ autoLink: true, botManagement: true, administration: options })
const disabled = JSON.stringify({ autoLink: true, botManagement: false, administration: options })
const original = JSON.stringify({ autoLink: true, administration: options })
const layout = {
  version: 1, server: { name: 'Workshop', description: '' },
  roles: ['guide', 'tester', 'member'].map(id => ({ id, name: id })),
  categories: [{
    id: 'public', name: 'Community', access: 'standard', roles: [],
    channels: ['lobby', 'rules'].map(id => ({ id, name: id, type: 'text' })),
  }],
}
const welcome = { channelId: 'lobby', template: 'Welcome {member}! See {channel:rules}.' }
const verification = { rulesChannelId: 'rules', roleId: 'member' }
const settings = {
  version: 1,
  modules: {
    welcome: true, verification: true, tickets: false, moderation: true, events: true, polls: true, playtesting: true,
  },
}
const source = '  ' + JSON.stringify(settings, null, 2).replaceAll('\n', '\r\n') + '\r\n'

const permissions = 'config/permissions.json'
const samples = {
  version: 1, everyone: ['ViewChannel', 'ReadMessageHistory', 'SendMessages'],
  roles: [{ id: '@bot', permissions: ['ManageRoles'] }, ...layout.roles.map(({ id }) => ({ id, permissions: [] }))],
  members: [], overwrites: [],
}

function fixture(prefix = '', root = '/work/Example') {
  const calls = []
  const files = new Map([
    [prefix + marker, enabled], [prefix + bot, source], [prefix + server, JSON.stringify(layout)],
    [prefix + permissions, JSON.stringify(samples)],
    [prefix + community, JSON.stringify({ version: 1, welcome, verification })],
  ])
  const workspace = {
    root,
    async list(folder) {
      calls.push(['list', folder])
      const entries = new Map()
      for (const path of files.keys()) {
        const base = folder ? folder + '/' : ''
        if (!path.startsWith(base)) continue
        const [name, child] = path.slice(base.length).split('/')
        entries.set(name, { name, isDir: !!child })
      }
      return [...entries.values()]
    },
    async read(path) {
      calls.push(['read', path])
      if (!files.has(path)) throw Error('untrusted file error')
      return files.get(path)
    },
  }
  const link = { root, path: prefix + server, legacy: false }
  const load = () => readBotManagement(workspace, link)
  return { workspace, files, link, calls, load }
}

test('reads only fixed files from a matching V1 link and preserves exact bot text, including in a wrapper', async () => {
  for (const prefix of ['', 'Example/']) {
    const { load, calls } = fixture(prefix, 'env://host/dev/work/Example')
    assert.deepEqual(await load(), { state: 'ready', config: settings, text: source, warnings: [] })
    assert.deepEqual(calls, [
      ['list', prefix ? 'Example' : ''], ['read', prefix + marker], ['list', prefix + 'config'],
      ['read', prefix + bot], ['read', prefix + server], ['read', prefix + community], ['read', prefix + permissions],
    ])
  }
})

test('unlinked, foreign, legacy and unrelated links cannot even list the workspace', async () => {
  const { workspace, link, calls } = fixture()
  assert.equal((await readBotManagement(undefined, link)).state, 'not-enabled')
  for (const candidate of [
    undefined, { ...link, root: '/elsewhere' }, { ...link, legacy: true },
    ...['other/config/server.json', '../config/server.json', 'settings.json', '/config/server.json']
      .map(path => ({ ...link, path })),
  ]) {
    assert.equal((await readBotManagement(workspace, candidate)).state, 'not-enabled')
  }
  assert.deepEqual(calls, [])
})

test('missing marker, existing administration and explicit opt-out never probe config', async () => {
  for (const text of [undefined, original, disabled]) {
    const { files, calls, load } = fixture()
    if (text) files.set(marker, text)
    else files.delete(marker)
    assert.equal((await load()).state, 'not-enabled')
    assert.deepEqual(calls, text ? [['list', ''], ['read', marker]] : [['list', '']])
  }
})

test('invalid markers cannot redirect reads and parser errors never expose their input', async () => {
  const { files, calls, load } = fixture()
  files.set(marker, JSON.stringify({ ...JSON.parse(enabled), path: 'other.json' }))
  const rejected = await load()
  assert.equal(rejected.state, 'invalid-marker')
  assert.doesNotMatch(rejected.message, /untrusted/)
  assert.deepEqual(calls, [['list', ''], ['read', marker]])
  files.set(marker, enabled)
  files.set(bot, '{')
  const invalid = await load()
  assert.equal(invalid.state, 'invalid-config')
  assert.doesNotMatch(invalid.message, /untrusted/)
  assert.deepEqual(calls.slice(2), [['list', ''], ['read', marker], ['list', 'config'], ['read', bot]])
})

test('missing bot, missing dependencies and inaccessible files have distinct outcomes', async () => {
  for (const path of [bot, server, community, permissions]) {
    const { files, load } = fixture()
    files.delete(path)
    assert.equal((await load()).state, path === bot ? 'missing-config' : 'invalid-dependency')
  }
  const missingFolder = fixture()
  for (const path of [bot, server, community, permissions]) missingFolder.files.delete(path)
  assert.equal((await missingFolder.load()).state, 'missing-config')
  assert.deepEqual(missingFolder.calls, [['list', ''], ['read', marker]])
  for (const operation of ['read', 'list']) {
    const { workspace, load } = fixture()
    workspace[operation] = async () => { throw Error('untrusted system message') }
    const result = await load()
    assert.equal(result.state, 'read-error')
    assert.doesNotMatch(result.message, /untrusted/)
  }
})

test('stale roles, invalid layouts and stale onboarding references fail without exposing file data', async () => {
  for (const role of ['guide', 'tester', 'member']) {
    const { files, load } = fixture()
    files.set(server, JSON.stringify({ ...layout, roles: layout.roles.filter(r => r.id !== role) }))
    assert.equal((await load()).state, 'invalid-dependency')
  }
  for (const [path, value] of [
    [server, { categories: [], roles: [] }], [community, {}],
    [community, { version: 1, welcome: { ...welcome, template: 'Read {channel:untrusted}' } }],
    [community, { version: 1, welcome, verification: { ...verification, rulesChannelId: 'untrusted' } }],
  ]) {
    const { files, load } = fixture()
    files.set(path, JSON.stringify(value))
    const result = await load()
    assert.equal(result.state, 'invalid-dependency')
    assert.doesNotMatch(result.message, /untrusted/)
  }
})

test('verification requires rules only while enabled', async () => {
  const { files, load } = fixture()
  files.set(community, JSON.stringify({ version: 1, welcome }))
  const result = await load()
  assert.equal(result.state, 'invalid-dependency')
  assert.match(result.message, /rules channel/)
  const config = { ...settings, modules: { ...settings.modules, verification: false } }
  files.set(bot, JSON.stringify(config))
  assert.equal((await load()).state, 'ready')
})

test('switching projects during discovery stops reads and later loads do not reuse results', async () => {
  const first = fixture()
  const second = fixture('', '/work/Second')
  second.files.set(marker, disabled)
  assert.equal((await first.load()).state, 'ready')
  assert.equal((await second.load()).state, 'not-enabled')
  first.calls.length = 0
  const read = first.workspace.read
  first.workspace.read = async path => {
    const text = await read(path)
    first.workspace.root = second.workspace.root
    return text
  }
  assert.equal((await first.load()).state, 'not-enabled')
  assert.deepEqual(first.calls, [['list', ''], ['read', marker]])
})

test('strict opt-in rejects duplicate keys, overlapping roles and non-boolean switches', async () => {
  for (const value of [
    enabled.replace('"botManagement"', '"botManagement":false,"botManagement"'),
    enabled.replace('"tester"', '"guide"'),
    enabled.replace('"guide"', '"guide","guide"'),
    enabled.replace('"botManagement":true', '"botManagement":"true"'),
  ]) {
    const { files, calls, load } = fixture()
    files.set(marker, value)
    assert.equal((await load()).state, 'invalid-marker')
    assert.deepEqual(calls, [['list', ''], ['read', marker]])
  }
  for (const text of [
    source.replace('"tickets"', '"tick\\u0065ts":true,"tickets"'),
    source.replace('false', '"false"'),
    source.replace('"tickets"', '"other"'),
    source.replace('"version": 1', '"version": 2'),
  ]) {
    const { files, load } = fixture()
    files.set(bot, text)
    assert.equal((await load()).state, 'invalid-config')
  }
})

test('delivery warnings omit payloads and stale optional references block the configuration', async () => {
  const { files, load } = fixture()
  const catalog = {
    version: 1, templates: [{ id: 'notice', content: 'Private content' }],
    messages: [{ id: 'sample', templateId: 'notice', label: 'Private label', channelId: 'rules' }],
  }
  files.set('config/messages.json', JSON.stringify(catalog))
  files.set(permissions, JSON.stringify({ ...samples, everyone: ['ViewChannel', 'ReadMessageHistory'] }))
  const result = await load()
  assert.equal(result.state, 'ready')
  assert.deepEqual(result.warnings.map(row => row.code), ['MESSAGE_SEND_BLOCKED', 'WELCOME_SEND_BLOCKED'])
  assert.doesNotMatch(JSON.stringify(result), /Private/)
  catalog.messages[0].channelId = 'removed'
  files.set('config/messages.json', JSON.stringify(catalog))
  assert.equal((await load()).state, 'invalid-dependency')
  files.delete('config/messages.json')
  files.set('config/threads.json', '{"version":1,"threads":[{"id":"sample","channelId":"removed","visibility":"public","memberIds":[]}]}')
  assert.equal((await load()).state, 'invalid-dependency')
})
