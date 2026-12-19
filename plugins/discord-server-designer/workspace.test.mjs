import { test } from 'node:test'
import assert from 'node:assert/strict'
import { baseline, compare, loadFile, replaceChecked, resolvePath, safeName, summary } from './src/workspace.ts'
import { create, session, starter } from './src/projects.ts'
import { format, toLegacy } from './src/model.ts'

test('workspace paths stay project relative and exclude hidden or unsafe names', () => {
  for (const path of [
    '../../server.json',
    'C:/server.json',
    '/tmp/server.json',
    'x\\..\\foo.json',
    '.git/config.json',
    'test.txt',
    'foo//a.json',
    'CON.json',
    'a\u202eb.json',
    'a.json:foo.json',
    '/',
    '',
  ]) {
    assert.throws(() => resolvePath('/open', path))
  }
  assert.equal(safeName('..'), false)
  assert.equal(resolvePath('/open/', 'sub/my file.json'), '/open/sub/my file.json')
  assert.equal(resolvePath('C:\\Work', 'sub/b.json'), 'C:\\Work/sub/b.json')
  const root = 'env://host/dev/home/agent/work/Bot Project'
  assert.equal(resolvePath(root, 'config/server.json'), root + '/config/server.json')
  assert.throws(() => resolvePath(root, '../server.json'))
  for (const bad of ['env://remote', 'env:///dev/project', 'env://host/../home', 'env://host/dev/../bot'])
    assert.throws(() => resolvePath(bad, 'server.json'))
})
test('compares disk and draft against the last successful checkpoint', async () => {
  const base = starter('Server', 'Minimal')
  const original = format(base)
  const link = await baseline('/active', 'server.json', false, original, base)
  assert.equal((await compare(link, base, original.trim())).state, 'synced')
  const local = structuredClone(base)
  local.server.name = 'Updated'
  assert.equal((await compare(link, local, original)).state, 'modified')
  assert.equal((await compare(link, base, format(local))).state, 'incoming')
  assert.equal((await compare(link, local, format(local))).state, 'synced')
  const other = structuredClone(base)
  other.server.name = 'External'
  assert.equal((await compare(link, local, format(other))).state, 'conflict')
  await assert.rejects(compare(link, local, '{}'))
  await assert.rejects(compare(link, local, toLegacy(other)), /format changed/)
})
test('legacy reload keeps matching IDs and role references and blocks lossy updates', async () => {
  const legacy = {
    roles: ['Guide'],
    categories: [{ name: 'Events', access: 'private', roles: ['Guide'], text: ['events'] }],
  }
  const text = JSON.stringify(legacy)
  const { config } = loadFile(text, 'Club')
  const link = await baseline('/active', 'settings/file.json', true, text, config)
  legacy.categories[0].text.push('calendar')
  const result = await compare(link, config, JSON.stringify(legacy))
  assert.equal(result.state, 'incoming')
  assert.deepEqual(result.disk.categories[0].roles, [config.roles[0].id])
  assert.equal(result.disk.categories[0].channels[0].id, config.categories[0].channels[0].id)
  config.categories[0].channels[0].topic = 'Details'
  const blocked = await compare(link, config, text)
  assert.equal(blocked.proposed, '')
  assert.match(blocked.reason, /custom channel settings/)
})
test('rejects a stale review, invalid input and failed verification', async () => {
  const before = format(starter('Original', 'Empty'))
  const after = format(starter('Changed', 'Empty'))
  let file = before
  const read = async () => file
  let writes = 0
  const write = async (_, value) => {
    writes++
    file = value
  }
  await assert.rejects(replaceChecked('a.json', after, before.trim(), read, write), /changed after review/)
  await assert.rejects(replaceChecked('a.json', '{}', before, read, write))
  assert.equal(writes, 0)
  await assert.rejects(
    replaceChecked('a.json', after, before, read, async () => {}),
    /verify/,
  )
  await replaceChecked('a.json', after, before, read, write)
  assert.equal(file, after)
  assert.equal(writes, 1)
})
test('undo, redo and duplication never resurrect a file binding or leak it to JSON', async () => {
  const project = create('Example', starter('Community', 'Minimal'))
  const s = session({}, { project, revision: 1 })
  const link = await baseline('/private', 'club.json', false, format(project.config), project.config)
  s.bind(link)
  s.change((c) => (c.server.name = 'Changed'))
  s.undo()
  assert.deepEqual(s.value.link, link)
  s.redo()
  assert.equal(create('Copy', s.value.config).link, undefined)
  assert.ok(!format(s.value.config).includes('/private'))
  s.bind()
  s.undo()
  assert.equal(s.value.link, undefined)
})
test('review compares the file to the draft using stable IDs', () => {
  const base = starter('Server', 'Minimal')
  const draft = structuredClone(base)
  draft.categories[0].access = 'private'
  draft.categories[0].channels[0].name = 'other'
  draft.categories[0].channels.pop()
  assert.deepEqual(summary(base, draft), [
    'Remove channel “Lounge”',
    'Edit category “Community” access',
    'Rename channel “general” to “other”',
  ])
})

test('auto-link looks only in the project or a single same-named wrapper folder', async () => {
  const { autoLinkTarget } = await import('./src/workspace.ts')
  const workspace = {
    root: 'env://host/dev/work/My Bot',
    list: async folder => folder === '' ? [{ name: 'My Bot', isDir: true }]
      : [{ name: 'discord-designer.json', isDir: false }],
    read: async path => {
      assert.equal(path, 'My Bot/discord-designer.json')
      return '{"autoLink":true,"file":"../wrong.json"}'
    },
  }
  assert.equal((await autoLinkTarget(workspace)).path, 'My Bot/config/server.json')
  workspace.list = async () => [{ name: 'Other', isDir: true }]
  assert.equal(await autoLinkTarget(workspace), undefined)
})
