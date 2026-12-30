import test from 'node:test'
import assert from 'node:assert/strict'
import { baseName, formatName, styles, suggestions } from './src/channelDesign.ts'
import { setup, templates } from './src/setups.ts'
import { previewChannelChanges } from './src/bulkChannels.ts'
import { setupIssues } from './src/setupIssues.ts'
function studioExample(channelId) {
  return {
    roles: [],
    messages: [
      {
        channelId,
        id: 'welcome',
        content: '{server} welcomes @everyone',
        title: 'Rules',
        description: 'Hello',
        footer: '',
        fields: [],
        color: '#3377cc',
      },
    ],
  }
}
import { catalog, validateStudio } from './src/studio.ts'
import { session, create } from './src/projects.ts'
import { format } from './src/model.ts'
import { simulation, demo, ccSettings } from './src/administration.ts'

test('names, icons, numbering and replacing each preset are predictable', () => {
  for (const style of styles)
    for (const name of ['rules', 'Town Hall', 'general', 'welcome', 'staff-chat']) {
      assert.equal(baseName(formatName(name, 'text', { style })), name)
    }
  assert.equal(
    formatName(
      'New Rules',
      'text',
      { style: 'Custom', letterCase: 'kebab-case', icon: '📖', pattern: '{n}・{icon}︱{name}' },
      3,
    ),
    '03・📖︱new-rules',
  )
  assert.throws(() => formatName('test', 'voice', { style: 'Custom', pattern: '{bad}' }))
  assert.throws(() => formatName('a'.repeat(100), 'text', { style: 'Framed' }))
  assert.equal(suggestions('text', setup('Example', 'Community', 'Emoji').categories[3])[0], 'moderation')
})
test('restyling preserves ids, selected order follows server order and a single undo restores all', () => {
  const config = setup('Sample', 'Study', 'Framed')
  const ids = config.categories.flatMap((c) => c.channels.map((ch) => ch.id))
  const result = previewChannelChanges(config, ids.toReversed(), {
    naming: { style: 'Custom', pattern: '{n}・{name}', strip: true },
  })
  assert.equal(result.config.categories[0].channels[0].name, '01・welcome')
  assert.deepEqual(
    result.config.categories.flatMap((c) => c.channels.map((ch) => ch.id)),
    ids,
  )
  const editor = session({}, { project: create('Demo', config), revision: 0 })
  editor.change((draft) => Object.assign(draft, result.config))
  editor.undo()
  assert.deepEqual(editor.value.config, config)
  assert.equal(editor.canUndo, false)
})
test('all supported template variants have informative CC preflight results', () => {
  for (const template of templates.slice(1))
    for (const style of styles) {
      const issues = setupIssues(setup('Test', template, style))
      assert.equal(issues.length === 0, style === 'Plain' && template !== 'Community')
      if (template === 'Community') assert.ok(issues.some((s) => s.includes('topic')))
    }
})
test('studio metadata stays local, rendered content is escaped, invalid artwork and placeholders fail', () => {
  const layout = setup('Example', 'Community', 'Plain')
  const draft = studioExample(layout.categories[1].channels[0].id)
  const editor = session({}, { project: create('Example', layout), revision: 0 })
  editor.design(draft)
  assert.equal(format(layout), format(editor.value.config))
  assert.match(catalog(layout, editor.value.studio).previews[0].payload.content, /Example.+＠everyone/)
  assert.throws(() => validateStudio({ ...draft, icon: 'https://example.invalid/icon.png' }))
  draft.messages[0].content = '{unknown}'
  assert.throws(() => catalog(layout, draft))
  editor.undo()
  assert.equal(editor.value.studio, undefined)
})
test('CC moderation, extensions, updates and notification role history round trip', () => {
  const layout = setup('Example', 'Community', 'Plain')
  const data = demo(layout)
  const s = simulation(layout, data)
  const author = 'visitor',
    staff = 'staff'
  const id = s.cases.report(author, 'member', 'Fictional report')
  s.cases.claim(staff, id)
  s.cases.investigate(staff, id, 'Private note')
  s.cases.resolve(staff, id, { type: 'warning', reason: 'Warning' })
  s.cases.appeal('member', id, 'Review requested')
  const article = s.knowledge.create(staff, {
    kind: 'FAQ',
    title: 'Help',
    category: 'Tips',
    body: 'Read the guide',
    tags: [],
    affectedVersions: [],
  })
  s.knowledge.publish(staff, article, 1)
  s.bugs.submit(author, { title: 'Fictional error', description: 'Reproducible error' })
  s.suggestions.submit(author, {
    title: 'New place',
    description: 'More topics',
    problem: 'Too many posts',
    improvement: 'Less noise',
  })
  s.suggestions.transition(staff, 1, 1, 'Published', 'Reviewed')
  s.giveaways.create(staff, { title: 'Example', prize: 'Example badge', startsAt: 0, endsAt: 5, winnerCount: 1 })
  s.giveaways.activate(staff, 1, 1)
  s.giveaways.enter(author, 1, 0)
  s.selfRoles.add(author, layout.roles[2].id, 0)
  s.updates.create(staff, {
    title: 'Welcome',
    body: 'Fictional news',
    channelId: layout.categories[1].channels[0].id,
    kind: 'Announcement',
  })
  s.updates.review(staff, 1, 1)
  s.updates.publish(staff, 1, 2)
  s.cases.advance(staff, 5)
  s.giveaways.end(staff, 1, 3)
  s.giveaways.draw(staff, 1, 4)
  const saved = s.progress.serialize()
  const restored = simulation(layout, data, saved)
  assert.equal(restored.progress.serialize(), saved)
  assert.equal(restored.cases.ownDecisions('member')[0].status, 'appealed')
  assert.equal(restored.knowledge.published(author)[0].title, 'Help')
  assert.equal(restored.bugs.mine('member').length, 0)
  assert.equal(restored.suggestions.published('member').length, 1)
  assert.equal(restored.updates.manage(staff)[0].status, 'Published')
  assert.equal(restored.giveaways.list(author)[0].won, true)
  assert.throws(() => restored.knowledge.manage(author))
})
test('linked CC projects preserve legacy applications and reject new ones', () => {
  const layout = setup('Example', 'Community', 'Plain')
  const data = demo(layout)
  delete data.demo
  const old = simulation(layout, data)
  old.applications.submit('visitor', { availability: 'Any', motivation: 'Try it' })
  data.cc = ccSettings('{"version":1,"modules":{"bugs":true}}')
  const current = simulation(layout, data, old.progress.serialize())
  assert.equal(current.applications.list('visitor').length, 1)
  assert.throws(
    () => current.applications.submit('member', { availability: 'Any', motivation: 'Try it' }),
    /retired/,
  )
  assert.throws(() => current.suggestions.submit('member', {}), /disabled/)
  assert.throws(() => ccSettings('{"version":1,"modules":{"bugs":"on"}}'))
})
