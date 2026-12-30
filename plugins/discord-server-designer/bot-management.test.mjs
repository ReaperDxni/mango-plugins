import { test } from 'node:test'
import assert from 'node:assert/strict'
import { effectScope, reactive, ref, watch } from 'vue'
import { readBotManagement, saveBotManagement, validateBotDraft } from './src/bot-management.ts'
import { useBotManagement, useBotReview } from './src/useBotManagement.ts'
import { readAdministration, saveCommunity, simulation } from './src/administration.ts'
import { auditPermissions } from './engine/core/permissions.ts'
import { planVerification, planWelcome, previewWelcomeTemplate } from './engine/community/index.ts'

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
    assert.deepEqual(await load(), { state: 'ready', path: prefix + bot, config: settings, text: source, warnings: [] })
    assert.deepEqual(calls, [
      ['list', prefix ? 'Example' : ''], ['read', prefix + marker], ['list', prefix + 'config'],
      ['read', prefix + bot], ['read', prefix + server], ['read', prefix + permissions], ['read', prefix + community],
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

async function management(t, project, saveBot) {
  const identity = ref('first')
  const scope = effectScope()
  t.after(() => scope.stop())
  const view = scope.run(() => useBotManagement(identity, project.workspace, () => project.link, saveBot))
  await new Promise(resolve => watch(view.loading, resolve, { once: true }))
  return { view, identity }
}

for (const required of [true, false]) {
  test('invalid optional dependencies pause actions and retain saved verification = ' + required, async t => {
    const project = fixture()
    const config = { ...settings, modules: { ...settings.modules, verification: required } }
    project.files.set(bot, JSON.stringify(config))
    project.files.set('config/messages.json', '{ "private draft":')
    const { view } = await management(t, project)
    assert.equal(view.result.value.state, 'invalid-dependency')
    assert.match(view.blocked.value, /config\/messages\.json/)
    assert.doesNotMatch(JSON.stringify(view.result.value), /private draft/)
    assert.deepEqual(view.switches.value, config.modules)
    project.files.delete('config/messages.json')
    project.files.set('config/threads.json', '{}')
    await view.refresh()
    assert.match(view.blocked.value, /config\/threads\.json/)
    assert.deepEqual(view.switches.value, config.modules)
    project.files.delete('config/threads.json')
    await view.refresh()
    assert.equal(view.result.value.state, 'ready')
    assert.equal(view.blocked.value, '')
    assert.deepEqual(view.switches.value, config.modules)
  })
}

test('only validated disk switches govern onboarding across dependency failures and draft conflicts', async t => {
  const project = fixture()
  const { view } = await management(t, project)
  const draft = { ...settings, modules: { ...settings.modules, verification: false } }
  view.edit(draft)
  project.files.set('config/messages.json', '{')
  await view.refresh()
  assert.deepEqual(view.switches.value, settings.modules)
  assert.match(view.validation.value, /config\/messages\.json/)
  project.files.set(bot, source.replace('"tickets": false', '"tickets": "false"'))
  await view.refresh()
  assert.equal(view.switches.value, undefined)
  assert.match(view.blocked.value, /config\/bot\.json/)
  assert.deepEqual(view.draft.value, draft)
  const external = { ...settings, modules: { ...settings.modules, tickets: true } }
  project.files.set(bot, JSON.stringify(external))
  await view.refresh()
  assert.deepEqual(view.switches.value, external.modules)
  assert.match(view.blocked.value, /config\/messages\.json/)
  project.files.delete('config/messages.json')
  await view.refresh()
  assert.equal(view.blocked.value, '')
  assert.match(view.validation.value, /module file changed/)
  assert.deepEqual(view.draft.value, draft)
  assert.deepEqual(view.switches.value, external.modules)
  view.cancel()
  assert.equal(view.validation.value, '')
  assert.deepEqual(view.result.value.config, external)
})

test('a dependency read error keeps the current switches only until the linked project changes', async t => {
  const project = fixture()
  project.files.set('config/messages.json/child.json', '{}')
  const { view, identity } = await management(t, project)
  assert.equal(view.result.value.state, 'read-error')
  assert.deepEqual(view.switches.value, settings.modules)
  assert.ok(view.blocked.value)

  const second = fixture('Example/')
  second.files.set('Example/' + bot, '{')
  for (const [path, value] of second.files) project.files.set(path, value)
  project.link = second.link
  identity.value = 'second'
  assert.equal(view.switches.value, undefined)
  await new Promise(resolve => watch(view.loading, resolve, { once: true }))
  assert.equal(view.result.value.state, 'invalid-config')
  assert.equal(view.switches.value, undefined)
  assert.ok(view.blocked.value)
})

test('draft verification uses only saved rules in the current project, without retaining community content', async () => {
  const first = fixture()
  const second = fixture('', '/work/Second')
  const off = { ...settings, modules: { ...settings.modules, verification: false } }
  first.files.set(bot, JSON.stringify(off))
  second.files.set(bot, JSON.stringify(off))
  first.files.set(community, JSON.stringify({ version: 1, welcome: { ...welcome, template: 'Private greeting' } }))
  const [missing, configured] = await Promise.all([first.load(), second.load()])
  assert.equal(missing.state, 'ready')
  assert.equal(configured.state, 'ready')
  const before = structuredClone(missing)
  first.calls.length = second.calls.length = 0
  const denied = validateBotDraft(missing, settings)
  assert.equal(denied.state, 'invalid-dependency')
  assert.match(denied.message, /rules channel and member role in config\/community\.json/)
  assert.doesNotMatch(JSON.stringify([missing, denied]), /Private greeting/)
  assert.equal(validateBotDraft(configured, settings).state, 'ready')
  assert.equal(validateBotDraft(missing, { ...off, modules: { ...off.modules, polls: false } }).state, 'ready')
  assert.deepEqual(missing, before)
  assert.deepEqual([...first.calls, ...second.calls], [])
  first.files.set(community, second.files.get(community))
  assert.equal(validateBotDraft(await first.load(), settings).state, 'ready')
  assert.deepEqual(validateBotDraft(missing, settings), denied)
})

test('drafts reject malformed switches and return canonical text without changing the saved baseline', async () => {
  const { load, calls } = fixture()
  const baseline = await load()
  const before = structuredClone(baseline)
  calls.length = 0
  for (const draft of [
    { ...settings, version: 2 }, { ...settings, untrusted: true },
    { ...settings, modules: { ...settings.modules, polls: 'untrusted' } },
    { ...settings, modules: { tickets: true } }, source.replace('"polls"', '"polls":true,"polls"'),
  ]) {
    const error = validateBotDraft(baseline, draft)
    assert.equal(error.state, 'invalid-config')
    assert.doesNotMatch(error.message, /untrusted/)
  }
  const next = { ...settings, modules: { ...settings.modules, tickets: true } }
  const draft = validateBotDraft(baseline, next)
  assert.equal(draft.state, 'ready')
  assert.deepEqual(draft.config, next)
  assert.equal(draft.text, JSON.stringify(next, null, 2) + '\n')
  assert.deepEqual(validateBotDraft(baseline, draft.text), draft)
  assert.deepEqual(baseline, before)
  assert.equal(baseline.text, source)
  assert.deepEqual(calls, [])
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
  const draft = validateBotDraft(result, { ...settings, modules: { ...settings.modules, welcome: false } })
  assert.deepEqual(draft.warnings, result.warnings)
  assert.doesNotMatch(JSON.stringify(draft), /Private/)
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
  const save = (value = reviewed, current = () => true) => saveCommunity(prefix, value, expected, layout, workspace, write, current)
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

test('onboarding switches skip member actions while keeping settings and template previews available', async () => {
  const { files, load } = fixture()
  const saved = await load()
  const { config } = validateBotDraft(saved, {
    ...settings, modules: { ...settings.modules, verification: false, welcome: false },
  })
  const rules = JSON.parse(files.get(community))
  const member = { displayName: 'Alex', bot: false }
  const action = { accepted: true, bot: false, roleIds: [] }
  assert.equal(planWelcome(layout, rules, member, config.modules).status, 'skipped')
  assert.equal(planVerification(layout, rules, action, config.modules).status, 'disabled')
  assert.match(previewWelcomeTemplate(layout, rules, member.displayName).content, /Alex/)
  assert.equal(planWelcome(layout, rules, member, saved.config.modules).status, 'preview')
  assert.equal(planVerification(layout, rules, action, saved.config.modules).status, 'assigned')
  assert.deepEqual(action.roleIds, [])
})

const exercises = {
  tickets: ({ tickets }) => [
    () => tickets.open('visitor', { category: 'Support', subject: 'Map', message: 'Where?' }),
    () => tickets.act('helper', 1, { type: 'claim' }),
  ],
  moderation: ({ cases }) => [
    () => cases.issue('helper', 'visitor', { type: 'warning', reason: 'Reminder' }),
    () => cases.revoke('helper', 1, 'Resolved'),
  ],
  events: ({ activities }) => [
    () => activities.schedule('helper', { title: 'Weekend', startsIn: 10, capacity: 1 }),
    () => activities.register('visitor', 1),
    () => activities.leave('visitor', 1),
    () => activities.cancel('helper', 1),
  ],
  polls: ({ activities }) => [
    () => activities.ask('helper', { question: 'Choose', options: ['A', 'B'], closesIn: 5 }),
    () => activities.vote('visitor', 1, 0),
    () => activities.close('helper', 1),
  ],
  playtesting: ({ applications }) => [
    () => applications.submit('visitor', { availability: 'Friday', motivation: 'Testing' }),
    () => applications.withdraw('visitor', 1),
    () => applications.review('helper', 1, { status: 'Approved', reason: 'Welcome' }),
  ],
}

for (const [id, actions] of Object.entries(exercises)) {
  test(id + ' switch blocks every mutation and replay, then re-enabling restores saved progress', async () => {
    const { workspace, files, load } = administrationFixture()
    const { samples } = await readAdministration(workspace, '')
    const modules = { ...settings.modules, tickets: true }
    const original = simulation(layout, samples.value)
    assert.equal(actions(original)[0](), 1)
    const saved = original.progress.serialize()
    files.set(bot, JSON.stringify({ version: 1, modules: { ...modules, [id]: false } }))
    const disabled = (await load()).config.modules
    const blocked = simulation(layout, samples.value, undefined, disabled)
    const denial = new RegExp(id + ' module is disabled in config/bot.json')
    const before = blocked.progress.serialize()
    for (const action of actions(blocked)) assert.throws(action, denial)
    assert.throws(() => simulation(layout, samples.value, saved, disabled), denial)
    assert.equal(blocked.progress.serialize(), before)
    const permitted = id === 'tickets' ? exercises.events : exercises.tickets
    assert.equal(permitted(blocked)[0](), 1)
    assert.equal(original.progress.serialize(), saved)
    files.set(bot, JSON.stringify({ version: 1, modules }))
    const restored = simulation(layout, samples.value, saved, (await load()).config.modules)
    assert.equal(restored.progress.serialize(), saved)
    actions(restored)[1]()
    assert.equal(restored.progress.count, 2)
  })
}

test('disabling modules keeps history and permission checks available, with timeouts on the shared clock', async () => {
  const { workspace } = administrationFixture()
  const { samples } = await readAdministration(workspace, '')
  const modules = { ...settings.modules, tickets: true }
  const session = simulation(layout, samples.value, undefined, modules)
  for (const actions of Object.values(exercises)) actions(session)[0]()
  session.cases.issue('helper', 'visitor', { type: 'timeout', minutes: 1, reason: 'Break' })
  for (const id of Object.keys(exercises)) modules[id] = false
  const saved = session.progress.serialize()
  assert.throws(() => session.cases.revoke('helper', 2, 'Done'), /moderation module is disabled/)
  assert.throws(() => session.tickets.act('helper', 1, { type: 'claim' }), /tickets module is disabled/)
  assert.equal(session.tickets.transcript('visitor', 1).history.length, 1)
  assert.equal(session.cases.history('helper')[0].status, 'active')
  assert.throws(() => session.cases.history('visitor'), /staff/)
  assert.equal(session.activities.events('visitor').length, 1)
  assert.equal(session.activities.polls('visitor').length, 1)
  assert.equal(session.applications.list('visitor').length, 1)
  const canPost = () => auditPermissions(layout, session.current(), session.threads)
    .members.find(m => m.id === 'visitor').channels[0].permissions.SendMessages.allowed
  assert.equal(canPost(), false)
  assert.equal(session.progress.serialize(), saved)
  session.cases.advance('helper', 1)
  assert.equal(session.cases.history('helper')[0].status, 'expired')
  assert.equal(canPost(), true)
  modules.tickets = true
  session.tickets.act('helper', 1, { type: 'claim' })
  assert.equal(session.tickets.transcript('visitor', 1).history.length, 2)
})

test('community saves recheck whether the saved switches require a verification rule', async () => {
  const { files, save, writes } = administrationFixture()
  const draft = JSON.stringify({ version: 1, welcome })
  await assert.rejects(save(draft), /Disable verification in config\/bot.json/)
  assert.deepEqual(writes, [])
  files.set(bot, JSON.stringify({ ...settings, modules: { ...settings.modules, verification: false } }))
  await save(draft)
  assert.deepEqual(writes, [[community, draft]])
})

const edited = { ...settings, modules: { ...settings.modules, tickets: true, events: false } }
const change = JSON.stringify(edited, null, 2) + '\n'

function writable(prefix = '') {
  const project = fixture(prefix)
  const writes = []
  async function write(path, value) {
    writes.push([path, value])
    project.files.set(path, value)
  }
  const save = (link, value, expected, current) =>
    saveBotManagement(project.workspace, link, value, expected, current, write)
  return { ...project, writes, save }
}

test('saving a review replaces only the linked bot file and verifies exact canonical bytes', async () => {
  for (const prefix of ['', 'Example/']) {
    const { save, files, link, writes, calls, load } = writable(prefix)
    const expected = new Map(files).set(prefix + bot, change)
    await save(link, change, source, () => true)
    assert.deepEqual(writes, [[prefix + bot, change]])
    assert.deepEqual(files, expected)
    assert.deepEqual(calls.slice(-2), [['read', prefix + bot], ['read', prefix + bot]])
    assert.deepEqual((await load()).config, edited)
  }
})

test('save checks the V1 link, opt-in, exact original, dependencies and canonical changes', async () => {
  for (const [file, text] of [
    [marker, disabled], [marker, original], [marker, undefined], [marker, '{'],
    [bot, undefined], [bot, source + ' '], [permissions, '{}'], ['config/messages.json', '{'],
    [server, '{}'], [community, JSON.stringify({ version: 1, welcome })],
  ]) {
    const { save, files, link, writes } = writable()
    if (text === undefined) files.delete(file)
    else files.set(file, text)
    await assert.rejects(save(link, change, source, () => true))
    assert.deepEqual(writes, [])
  }
  const { save, calls, files, link, writes } = writable()
  for (const override of [{ legacy: true }, { root: '/foreign' }, { path: '../' + server }, { path: bot }])
    await assert.rejects(save({ ...link, ...override }, change, source, () => true))
  assert.deepEqual(calls, [])
  for (const value of [change.trim(), '{', change + ' ', JSON.stringify(settings, null, 2) + '\n'])
    await assert.rejects(save(link, value, source, () => true))
  const off = JSON.stringify({ ...settings, modules: { ...settings.modules, verification: false } })
  files.set(bot, off)
  files.set(community, JSON.stringify({ version: 1, welcome }))
  await assert.rejects(save(link, change, off, () => true), /verification rule/)
  assert.deepEqual(writes, [])
})

test('the final comparison catches last-minute edits, rejected confirmations and link changes', async () => {
  for (const reason of ['edited', 'cancelled', 'relinked']) {
    const { workspace, files, save, link, writes } = writable()
    const read = workspace.read
    let reads = 0, current = true
    workspace.read = async path => {
      if (path === bot && ++reads === 2) {
        if (reason === 'edited') files.set(bot, source + ' ')
        if (reason === 'cancelled') current = false
        if (reason === 'relinked') link.path = 'Example/' + server
      }
      return read(path)
    }
    await assert.rejects(save(link, change, source, () => current), /changed/)
    assert.equal(reads, 2)
    assert.deepEqual(writes, [])
  }
})

test('failed writes and mismatched readback preserve the draft and never expose host exceptions', async t => {
  for (const failed of [true, false]) {
    const project = fixture()
    const write = async path => {
      if (failed) throw Error('untrusted path')
      project.files.set(path, change + ' ')
    }
    const save = (...args) => saveBotManagement(project.workspace, ...args, write)
    const { view } = await management(t, project, save)
    view.edit(edited)
    await view.save()
    assert.equal(view.saving.value, false)
    assert.equal(view.saveStatus.value, '')
    assert.equal(view.uncertain.value, true)
    assert.match(view.saveError.value, /Could not verify.*Check config\/bot.json/)
    await view.refresh(true)
    assert.match(view.saveError.value, /Could not verify/)
    assert.doesNotMatch(view.saveError.value, /untrusted/)
    assert.deepEqual(view.draft.value, edited)
    assert.deepEqual(view.switches.value, failed ? settings.modules : edited.modules)
    await view.refresh()
    assert.deepEqual(view.draft.value, edited)
    view.cancel()
    assert.equal(view.draft.value, undefined)
  }
})

test('review captures exact original and proposed text, expires on changes and can only be used once', async t => {
  const project = writable('Example/')
  const { view } = await management(t, project, project.save)
  const props = reactive(view)
  const { review, confirm, reviewed } = useBotReview(props)
  const input = structuredClone(edited)
  view.edit(input)
  review()
  const snapshot = reviewed.value
  assert.ok(Object.isFrozen(snapshot))
  assert.deepEqual(snapshot, { path: 'Example/' + bot, expected: source, value: change })
  input.modules.polls = false
  assert.equal(view.draft.value.modules.polls, true)
  view.edit(input)
  view.edit(edited)
  assert.equal(confirm(), false)
  review()
  await view.refresh()
  assert.equal(confirm(), false)
  review()
  assert.equal(confirm(), true)
  assert.equal(confirm(), false)
  await Promise.all([view.save(), view.save(), view.refresh()])
  assert.deepEqual(project.writes, [[snapshot.path, snapshot.value]])
  assert.equal(view.draft.value, undefined)
  assert.equal(view.saveStatus.value, 'Saved and verified Example/config/bot.json.')
  assert.deepEqual(view.switches.value, edited.modules)
  await view.refresh()
  assert.deepEqual(view.switches.value, edited.modules)
})

test('external edits and withdrawn opt-in retain pending changes without writing', async t => {
  for (const [path, replacement] of [[bot, source + ' '], [marker, disabled]]) {
    const project = writable()
    const { view } = await management(t, project, project.save)
    view.edit(edited)
    project.files.set(path, replacement)
    await view.save()
    assert.ok(view.saveError.value)
    await view.refresh()
    assert.deepEqual(view.draft.value, edited)
    assert.equal(view.visible.value, path === bot)
    if (path === bot) assert.match(view.validation.value, /module file changed/)
    else assert.equal(view.switches.value, undefined)
    await view.save()
    assert.deepEqual(project.writes, [])
  }
})

test('changing projects during a save invalidates the writer and discards late results, even on return', async t => {
  const project = writable()
  const second = fixture('Example/')
  for (const entry of second.files) project.files.set(...entry)
  const first = project.link
  const gate = Promise.withResolvers()
  let stillCurrent
  const { view, identity } = await management(t, project, async (...args) => {
    stillCurrent = args[3]
    await gate.promise
    await project.save(...args)
  })
  view.edit(edited)
  const pending = view.save()
  assert.ok(stillCurrent())
  assert.equal(view.saving.value, true)
  for (const link of [second.link, first]) {
    project.link = link
    identity.value = link.path
    assert.equal(view.saving.value, false)
    assert.equal(view.draft.value, undefined)
    assert.equal(view.switches.value, undefined)
    await new Promise(resolve => watch(view.loading, resolve, { once: true }))
    assert.equal(view.result.value.path, link.path.replace('server.json', 'bot.json'))
    assert.equal(stillCurrent(), false)
  }
  gate.resolve()
  await pending
  assert.deepEqual(project.writes, [])
  assert.equal(view.saveStatus.value, '')
  assert.equal(view.saveError.value, '')
})

// Capture the bytes at the start of one read so later file changes cannot affect its result.
function deferRead(project, path) {
  const started = Promise.withResolvers()
  const release = Promise.withResolvers()
  const read = project.workspace.read
  project.workspace.read = async file => {
    if (file !== path) return read(file)
    project.workspace.read = read
    const text = await read(file)
    started.resolve()
    await release.promise
    return text
  }
  return { started: started.promise, resume: release.resolve, fail: release.reject }
}

function assertChecking(view) {
  assert.equal(view.checking.value, true)
  assert.match(view.blocked.value, /Checking permissions and modules/)
  assert.equal(view.botSamples.value, undefined)
}

function helperIsStaff(view) {
  return simulation(layout, view.botSamples.value).profiles.find(p => p.id === 'helper').staff
}

function revokeHelper(project) {
  const roster = JSON.parse(project.files.get(permissions))
  roster.members[1].roleIds = []
  project.files.set(permissions, JSON.stringify(roster))
}

test('a background check blocks immediately and restores unchanged settings without applying the draft', async t => {
  const project = administrationFixture()
  const { view } = await management(t, project)
  view.edit(edited)
  const review = useBotReview(reactive(view))
  review.review()
  assert.ok(review.reviewed.value)
  const gate = deferRead(project, community)
  const pending = view.refresh(true)
  assertChecking(view)
  await gate.started
  assertChecking(view)
  assert.equal(review.confirm(), false)
  view.edit(settings)
  gate.resume()
  await pending
  assert.equal(view.checking.value, false)
  assert.equal(view.blocked.value, '')
  assert.ok(helperIsStaff(view))
  assert.deepEqual(view.switches.value, settings.modules)
  assert.deepEqual(view.draft.value, edited)
})

test('a delayed roster read revokes staff even when the optional message read fails', async t => {
  const project = administrationFixture()
  const { view } = await management(t, project)
  assert.ok(helperIsStaff(view))
  revokeHelper(project)
  project.files.set('config/messages.json/child.json', '{}')
  const gate = deferRead(project, permissions)
  const pending = view.refresh(true)
  await gate.started
  assertChecking(view)
  gate.resume()
  await pending
  assert.equal(view.checking.value, false)
  assert.ok(view.blocked.value)
  assert.equal(helperIsStaff(view), false)
})

test('a failed permission read leaves actions blocked until fresh samples arrive', async t => {
  const project = administrationFixture()
  const { view } = await management(t, project)
  const gate = deferRead(project, permissions)
  const pending = view.refresh(true)
  await gate.started
  assertChecking(view)
  gate.fail(Error('Synthetic host error'))
  await pending
  assert.equal(view.checking.value, false)
  assert.equal(view.botSamples.value, undefined)
  assert.match(view.blocked.value, /Check file access/)
  await view.refresh(true)
  assert.equal(view.blocked.value, '')
  assert.ok(helperIsStaff(view))
})

for (const late of [false, true]) {
  test('only the latest read can authorize staff and events when the older read finishes ' + (late ? 'last' : 'first'), async t => {
    const project = administrationFixture()
    const { view } = await management(t, project)
    assert.ok(helperIsStaff(view))
    assert.ok(view.switches.value.events)
    const old = deferRead(project, community)
    const first = view.refresh(true)
    await old.started
    revokeHelper(project)
    project.files.set(bot, change)
    const latest = deferRead(project, bot)
    const second = view.refresh(true)
    await latest.started
    if (!late) {
      old.resume()
      await first
    }
    assertChecking(view)
    latest.resume()
    await second
    assert.equal(view.checking.value, false)
    assert.equal(view.blocked.value, '')
    if (late) {
      old.resume()
      await first
    }
    assert.equal(helperIsStaff(view), false)
    assert.equal(view.switches.value.events, false)
  })
}

test('a notification during the final save check supersedes stale staff without losing verification', async t => {
  const project = administrationFixture()
  const written = Promise.withResolvers()
  const { view } = await management(t, project, async (...args) => {
    await saveBotManagement(project.workspace, ...args, async (path, text) => {
      project.files.set(path, text)
      await view.refresh(true)
      assertChecking(view)
    })
    written.resolve(deferRead(project, community))
  })
  const restored = []
  const stop = watch(view.checking, checking => {
    if (!checking) restored.push(helperIsStaff(view))
  }, { flush: 'sync' })
  t.after(stop)
  view.edit(edited)
  const saving = view.save()
  const stale = await written.promise
  await stale.started
  assertChecking(view)
  revokeHelper(project)
  const current = deferRead(project, permissions)
  const pending = view.refresh(true)
  await current.started
  stale.resume()
  await saving
  assertChecking(view)
  assert.equal(view.saving.value, true)
  current.resume()
  await pending
  assert.deepEqual(restored, [false])
  assert.equal(view.saving.value, false)
  assert.equal(view.draft.value, undefined)
  assert.deepEqual(view.switches.value, edited.modules)
  assert.equal(view.saveStatus.value, 'Saved and verified config/bot.json.')
})

test('plain Administration stays usable during marker discovery and pauses when the project opts in', async t => {
  const project = administrationFixture()
  project.files.set(marker, original)
  const { view } = await management(t, project)
  const discovery = deferRead(project, marker)
  const pending = view.refresh(true)
  await discovery.started
  assert.equal(view.checking.value, false)
  assert.equal(view.blocked.value, '')
  discovery.resume()
  await pending
  assert.ok(!project.calls.some(([, name]) => name === bot))
  project.files.set(marker, enabled)
  const optIn = deferRead(project, bot)
  const enabledRead = view.refresh(true)
  await optIn.started
  assertChecking(view)
  optIn.resume()
  await enabledRead
  assert.equal(view.checking.value, false)
  assert.ok(helperIsStaff(view))
})

test('switching links supersedes a pending check and unlinking restores local exercises', async t => {
  const project = administrationFixture()
  const second = administrationFixture('Example/')
  for (const entry of second.files) project.files.set(...entry)
  project.files.set('Example/' + bot, change)
  const { view, identity } = await management(t, project)
  const old = deferRead(project, community)
  const first = view.refresh(true)
  await old.started
  const current = deferRead(project, 'Example/' + bot)
  project.link = second.link
  identity.value = 'second'
  await current.started
  old.resume()
  await first
  assertChecking(view)
  assert.equal(view.switches.value, undefined)
  const finished = new Promise(resolve => watch(view.loading, resolve, { once: true }))
  current.resume()
  await finished
  assert.deepEqual(view.switches.value, edited.modules)
  project.calls.length = 0
  project.link = undefined
  identity.value = 'local'
  assert.equal(view.checking.value, false)
  assert.equal(view.blocked.value, '')
  assert.equal(view.botSamples.value, undefined)
  assert.equal(view.switches.value, undefined)
  await view.refresh(true)
  assert.deepEqual(project.calls, [])
})

test('a late opt-out roster cannot reinstate old staff after the marker is restored', async t => {
  const project = administrationFixture()
  const { view } = await management(t, project)
  project.files.set(marker, disabled)
  const old = deferRead(project, permissions)
  const pending = view.refresh(true)
  await old.started
  assertChecking(view)
  assert.equal(view.visible.value, false)
  revokeHelper(project)
  project.files.set(marker, enabled)
  await view.refresh(true)
  old.resume()
  await pending
  assert.equal(view.checking.value, false)
  assert.equal(view.visible.value, true)
  assert.equal(helperIsStaff(view), false)
})

test('broken messages cannot hide staff revocation and unverified samples never replace valid permissions', async t => {
  const project = administrationFixture()
  const { view } = await management(t, project)
  const staff = () => simulation(layout, view.botSamples.value).profiles.find(p => p.id === 'helper').staff
  assert.ok(staff())
  const before = project.files.get(permissions)
  const update = JSON.parse(before)
  update.members[1].roleIds = []
  project.files.set(permissions, JSON.stringify(update))
  for (const bad of ['config/messages.json', 'config/messages.json/child.json']) {
    project.files.set(bad, '{')
    await view.refresh()
    assert.ok(view.blocked.value)
    assert.equal(staff(), false)
    project.files.delete(bad)
  }
  for (const invalid of ['{', JSON.stringify({ ...update, members: [{ id: 'helper', roleIds: ['missing'] }] })]) {
    project.files.set(permissions, invalid)
    await view.refresh()
    assert.equal(view.botSamples.value, undefined)
    assert.ok(view.blocked.value)
  }
  project.files.set(permissions, before)
  await view.refresh()
  assert.ok(staff())
})

test('relinking within the same project drops the review before a writer can target the new file', async t => {
  const project = writable()
  const wrapper = fixture('Example/')
  for (const entry of wrapper.files) project.files.set(...entry)
  const { view } = await management(t, project, project.save)
  view.edit(edited)
  const { review, confirm } = useBotReview(reactive(view))
  review()
  project.link = wrapper.link
  await view.save()
  assert.equal(confirm(), false)
  assert.equal(view.saving.value, false)
  assert.equal(view.draft.value, undefined)
  assert.deepEqual(project.writes, [])
  await view.refresh()
  assert.equal(view.result.value.path, 'Example/' + bot)
})

test('a late readback from a completed write never updates another project', async t => {
  const project = writable()
  const first = project.link
  const wrapper = fixture('Example/')
  for (const entry of wrapper.files) project.files.set(...entry)
  const started = Promise.withResolvers()
  const gate = Promise.withResolvers()
  const read = project.workspace.read
  project.workspace.read = async path => {
    const text = await read(path)
    if (path === bot && text === change) {
      started.resolve()
      await gate.promise
    }
    return text
  }
  const { view, identity } = await management(t, project, project.save)
  view.edit(edited)
  const pending = view.save()
  await started.promise
  assert.deepEqual(project.writes, [[bot, change]])
  project.link = wrapper.link
  identity.value = 'second'
  await view.refresh()
  gate.resolve()
  await pending
  assert.equal(view.saveError.value, '')
  assert.equal(view.saveStatus.value, '')
  assert.deepEqual(view.switches.value, settings.modules)
  project.link = first
  identity.value = 'first'
  await view.refresh()
  assert.deepEqual(view.switches.value, edited.modules)
})

test('missing or invalid switches leave the current permission audit available without enabling actions', async t => {
  const project = administrationFixture()
  const { view } = await management(t, project)
  const updated = JSON.parse(project.files.get(permissions))
  updated.members[1].roleIds = []
  project.files.set(permissions, JSON.stringify(updated))
  for (const value of [undefined, '{']) {
    if (value) project.files.set(bot, value)
    else project.files.delete(bot)
    await view.refresh()
    assert.ok(view.blocked.value)
    assert.equal(view.switches.value, undefined)
    const samples = view.botSamples.value
    assert.deepEqual(auditPermissions(layout, samples.fixture, samples.threads)
      .members.find(p => p.id === 'helper').roleIds, [])
  }
})

test('withdrawn opt-in rechecks Administration independently and never falls back to stale staff', async t => {
  const project = administrationFixture('Example/')
  const { view } = await management(t, project)
  const isStaff = () => simulation(layout, view.botSamples.value).profiles.find(p => p.id === 'helper').staff
  assert.ok(isStaff())
  const path = 'Example/' + permissions
  const updated = JSON.parse(project.files.get(path))
  updated.members[1].roleIds = []
  project.calls.length = 0
  project.files.delete('Example/' + marker)
  await view.refresh(true)
  assert.equal(view.visible.value, false)
  assert.ok(view.blocked.value)
  assert.equal(view.botSamples.value, undefined)
  project.files.set('Example/' + marker, disabled)
  project.files.set(path, '{')
  await view.refresh(true)
  assert.ok(view.blocked.value)
  assert.equal(view.botSamples.value, undefined)
  project.files.set(path, JSON.stringify(updated))
  await view.refresh(true)
  assert.equal(view.blocked.value, '')
  assert.equal(isStaff(), false)
  assert.ok(!project.calls.some(([, name]) => name.endsWith(bot)))
})

for (const state of ['missing-config', 'invalid-config']) {
  test('a verified write followed by ' + state + ' preserves the original and requires a new review', async t => {
    const project = writable()
    const { view } = await management(t, project, async (...args) => {
      await project.save(...args)
      if (project.writes.length !== 1) return
      if (state === 'missing-config') project.files.delete(bot)
      else project.files.set(bot, '{')
    })
    const review = useBotReview(reactive(view))
    view.edit(edited)
    review.review()
    assert.ok(review.confirm())
    await view.save()
    for (const background of [true, false]) {
      await view.refresh(background)
      assert.equal(view.result.value.state, state)
      assert.equal(view.saveStatus.value, '')
      assert.match(view.saveError.value, /after verification/)
      assert.deepEqual(view.draft.value, edited)
      assert.deepEqual(view.original.value, settings)
      assert.equal(view.switches.value, undefined)
      review.review()
      assert.equal(review.confirm(), false)
      await view.save()
    }
    project.files.set(bot, source + ' ')
    await view.refresh()
    assert.match(view.validation.value, /module file changed/)
    await view.save()
    assert.deepEqual(project.writes, [[bot, change]])
    project.files.set(bot, source)
    await view.refresh()
    assert.equal(view.saveError.value, '')
    assert.equal(view.validation.value, '')
    assert.equal(review.confirm(), false)
    review.review()
    assert.equal(review.reviewed.value.expected, source)
    assert.equal(review.reviewed.value.value, change)
    assert.ok(review.confirm())
    await view.save()
    assert.equal(view.draft.value, undefined)
    assert.equal(view.saveStatus.value, 'Saved and verified config/bot.json.')
    assert.deepEqual(project.writes, [[bot, change], [bot, change]])
    project.files.delete(bot)
    await view.refresh(true)
    assert.equal(view.saveStatus.value, '')
  })
}

test('verified writes clear the draft even when access disappears before the refresh', async t => {
  const project = writable('Example/')
  const { view, identity } = await management(t, project, async (...args) => {
    await project.save(...args)
    project.files.set('Example/' + marker, disabled)
  })
  view.edit(edited)
  await view.save()
  const confirmation = 'Saved and verified Example/config/bot.json.'
  assert.equal(view.saveStatus.value, confirmation)
  assert.equal(view.saveError.value, '')
  assert.equal(view.draft.value, undefined)
  assert.equal(view.visible.value, false)
  assert.deepEqual(project.writes, [['Example/' + bot, change]])
  await view.refresh(true)
  assert.equal(view.saveStatus.value, confirmation)
  project.files.set('Example/' + marker, enabled)
  await view.refresh()
  assert.equal(view.saveStatus.value, confirmation)
  assert.deepEqual(view.switches.value, edited.modules)
  project.files.set('Example/' + bot, source)
  await view.refresh(true)
  assert.equal(view.saveStatus.value, '')
  assert.deepEqual(view.switches.value, settings.modules)
  view.edit(edited)
  await view.save()
  assert.equal(view.saveStatus.value, confirmation)
  identity.value = 'another project'
  assert.equal(view.saveStatus.value, '')
})

test('an interrupted write keeps the file inspection warning across access checks', async t => {
  const project = fixture()
  const write = async (path, value) => {
    project.files.set(path, value)
    project.files.set(marker, disabled)
    throw Error('Synthetic host error')
  }
  const { view } = await management(t, project, (...args) => saveBotManagement(project.workspace, ...args, write))
  view.edit(edited)
  await view.save()
  assert.equal(project.files.get(bot), change)
  for (const text of [disabled, '{', enabled]) {
    project.files.set(marker, text)
    await view.refresh()
    assert.equal(view.saveStatus.value, '')
    assert.match(view.saveError.value, /Check config\/bot.json and the Git diff/)
    assert.equal(view.uncertain.value, true)
    assert.deepEqual(view.draft.value, edited)
  }
  view.cancel()
  assert.equal(view.saveError.value, '')
  assert.equal(view.uncertain.value, false)
  assert.deepEqual(view.switches.value, edited.modules)
})

test('CC extensions load only in opted-in projects and protect the retired switch',async()=>{
  const {workspace,files,link,load}=fixture()
  files.set('config/extensions.json',JSON.stringify({version:1,modules:{suggestions:true}}))
  files.set('config/self-roles.json',JSON.stringify({version:1,panels:[]}))
  let latest
  const ready=await readBotManagement(workspace,link,data=>{latest=data})
  assert.equal(ready.state,'ready')
  assert.equal(latest.cc.extensions.suggestions,true)
  assert.equal(latest.cc.extensions.updates,false)
  assert.equal(latest.cc.verificationRoleId,'member')
  const change=structuredClone(ready.config)
  change.modules.playtesting=false
  assert.equal(validateBotDraft(ready,change).state,'invalid-dependency')
  files.set('config/extensions.json','{"version":1,"modules":{"unknown":true}}')
  assert.equal((await load()).state,'invalid-dependency')
})

test('a removed tester role in the CC marker does not block current modules or hide a missing staff role', async () => {
  const { workspace, files, link, load } = fixture()
  function setRoles(staffRoleIds) {
    files.set(marker, JSON.stringify({
      autoLink: true, botManagement: true, administration: { staffRoleIds, testerRoleId: 'old-tester' },
    }))
  }
  setRoles(['guide'])
  assert.equal((await load()).state, 'invalid-dependency')
  files.set('config/extensions.json', '{"version":1,"modules":{}}')
  let roster
  const result = await readBotManagement(workspace, link, data => { roster = data })
  assert.equal(result.state, 'ready')
  assert.equal(roster.options.testerRoleId, undefined)
  assert.equal(simulation(layout, roster).retired, true)
  assert.equal((await load()).state, 'ready')
  setRoles(['former-guide'])
  assert.equal((await load()).state, 'invalid-dependency')
})
