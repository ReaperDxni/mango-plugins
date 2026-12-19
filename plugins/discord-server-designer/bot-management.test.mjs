import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readBotManagement } from './src/bot-management.ts'
import { readAdministration, saveCommunity, simulation } from './src/administration.ts'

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

const threadFile = 'config/threads.json'
const scenario = { id: 'help', channelId: 'lobby', visibility: 'public', memberIds: [] }
function administrationFixture(prefix = '') {
  const project = fixture(prefix)
  const { workspace, files } = project
  const members = [{ id: 'visitor', roleIds: [] }, { id: 'helper', roleIds: ['guide'] }]
  files.set(prefix + permissions, JSON.stringify({ ...samples, members }))
  const expected = JSON.stringify({ version: 1, welcome, verification: { ...verification, rulesChannelId: 'lobby' } })
  const reviewed = JSON.stringify({ version: 1, welcome, verification })
  files.set(prefix + community, expected)
  const writes = []
  async function write(path, value) {
    writes.push([path, value])
    files.set(path, value)
  }
  const save = (value = reviewed) => saveCommunity(prefix, value, expected, layout, workspace, write)
  return { ...project, writes, reviewed, save }
}

test('administration and verification saves support absent and valid thread scenarios in either root', async () => {
  for (const prefix of ['', 'Example/']) {
    for (const threads of [[], [scenario]]) {
      const { workspace, files, calls, writes, reviewed, save, load } = administrationFixture(prefix)
      if (threads.length) files.set(prefix + threadFile, JSON.stringify({ version: 1, threads }))
      assert.equal((await load()).state, 'ready')
      calls.length = 0
      const result = await readAdministration(workspace, prefix)
      assert.equal(result.samples.status, 'fulfilled')
      assert.deepEqual(result.samples.value.threads, threads)
      const session = simulation(layout, result.samples.value)
      assert.deepEqual(session.profiles.map(profile => profile.staff), [false, true])
      await save()
      assert.deepEqual(writes, [[prefix + community, reviewed]])
      assert.deepEqual(calls.filter(([op]) => op === 'list'), [['list', prefix + 'config'], ['list', prefix + 'config']])
      assert.equal(calls.filter(([, path]) => path === prefix + threadFile).length, threads.length ? 2 : 0)
      assert.deepEqual(calls.at(-1), ['read', prefix + community])
      assert.equal((await load()).state, 'ready')
    }
  }
})

test('thread errors block both administration samples and verification saves without writing', async () => {
  for (const failure of ['malformed', 'invalid', 'unreadable', 'directory', 'listing']) {
    const { workspace, files, writes, save, calls } = administrationFixture()
    if (failure === 'malformed') files.set(threadFile, '{')
    if (failure === 'invalid') files.set(threadFile, '{"version":1,"threads":[{}]}')
    if (failure === 'directory') files.set(threadFile + '/child.json', '{}')
    if (failure === 'listing') workspace.list = async () => { throw Error('Listing failed') }
    if (failure === 'unreadable') {
      files.set(threadFile, JSON.stringify({ version: 1, threads: [scenario] }))
      const read = workspace.read
      workspace.read = async path => {
        if (path === threadFile) throw Error('Read failed')
        return read(path)
      }
    }
    const result = await readAdministration(workspace, '')
    assert.equal(result.community.status, 'fulfilled', failure)
    assert.equal(result.samples.status, 'rejected', failure)
    await assert.rejects(save(), { message: result.samples.reason.message })
    assert.deepEqual(writes, [], failure)
    if (failure === 'directory') assert.ok(!calls.some(([, path]) => path === threadFile))
  }
})

test('a verification save rechecks new thread references and still enforces role and file checks', async () => {
  const { workspace, files, writes, save, reviewed } = administrationFixture()
  assert.equal((await readAdministration(workspace, '')).samples.status, 'fulfilled')
  files.set(threadFile, JSON.stringify({ version: 1, threads: [{ ...scenario, channelId: 'removed' }] }))
  await assert.rejects(save(), /Invalid thread parent/)
  files.delete(threadFile)
  await assert.rejects(save(reviewed.replace('"member"', '"guide"')), /staff/)
  files.set(community, files.get(community) + ' ')
  await assert.rejects(save(), /Community file changed/)
  files.set(server, JSON.stringify({ ...layout, server: { name: 'Updated', description: '' } }))
  await assert.rejects(save(), /sync the server design/)
  files.set(marker, '{}')
  await assert.rejects(save(), /Enable administration/)
  assert.deepEqual(writes, [])
})

test('Bot Management and Onboarding both exclude staff and tester roles without elevated permissions', async () => {
  const { files, load, reviewed, save, writes } = administrationFixture()
  const original = files.get(community)
  for (const role of ['guide', 'tester']) {
    const draft = reviewed.replace('"member"', JSON.stringify(role))
    files.set(community, draft)
    const result = await load()
    assert.equal(result.state, 'invalid-dependency')
    assert.match(result.message, /ordinary member role in config\/community\.json/)
    files.set(community, original)
    await assert.rejects(save(draft), /staff, tester/)
    assert.equal((await load()).state, 'ready')
  }
  assert.deepEqual(writes, [])
})

test('the linked project checks rendered message limits independently of profile order', async () => {
  const { files, load } = fixture()
  files.set('config/messages.json', JSON.stringify({
    version: 1, templates: [{ id: 'notice', content: 'a'.repeat(1996) + '{member}' }],
    messages: [{ id: 'sample', templateId: 'notice', label: 'News', channelId: 'rules' }],
  }))
  for (const ids of [['one', 'second_profile'], ['second_profile', 'one'], [], ['one']]) {
    const members = ids.map(id => ({ id, roleIds: [] }))
    files.set(permissions, JSON.stringify({ ...samples, members }))
    const result = await load()
    assert.equal(result.state, ids.length === 1 ? 'ready' : 'invalid-dependency')
    if (result.state !== 'ready') assert.match(result.message, /config\/messages\.json/)
  }
})
