import test from 'node:test'
import assert from 'node:assert/strict'
import { baseName, categoryStyle, createNames, formatName, styles, suggestions } from './src/channelDesign.ts'
import { channelSets, missingIdeas } from './src/channelSets.ts'
import { types } from './src/model.ts'
import { setup } from './src/setups.ts'

const category = (names = []) => ({
  id: 'group',
  name: 'Group',
  access: 'standard',
  roles: [],
  channels: names.map((name, i) => ({ id: 'ch' + i, name, type: 'text' })),
})
test('match only built-in styles with a strict majority including flags and compound emoji', () => {
  for (const style of styles) {
    for (const icon of ['🎧', '🇩🇪', '🧑🏽‍💻', '🏳️‍🌈', '1️⃣']) {
      const decorated = formatName('games', 'text', { style, icon })
      assert.equal(baseName(decorated), 'games')
      assert.equal(categoryStyle(category([decorated, decorated, 'plain'])), style)
      assert.equal(categoryStyle(category([decorated, 'plain'])), 'Plain')
    }
    for (const c of setup('Server', 'Community', style).categories) assert.equal(categoryStyle(c), style)
  }
  assert.equal(baseName('【staff】private'), '【staff】private')
  assert.equal(categoryStyle(category()), 'Plain')
  assert.equal(formatName('faq-and-afk', 'text', { style: 'Plain', letterCase: 'Title Case' }), 'FAQ And AFK')
})

test('sets fill gaps across whitespace, styles and case, preserve typed lines and continue numbering', () => {
  const c = category(['【🎧】Music', '│ Quiet-Room', '03 ﹒ Lobby', 'Staff Chat'])
  assert.deepEqual(
    missingIdeas(['Quiet Room', 'Music', 'AFK', 'Study', 'Lounge'], 'MY room\nSTUDY', c, 'voice', {
      style: 'Index',
    }),
    ['AFK', 'Lounge'],
  )
  assert.deepEqual(createNames('MY room\nSTUDY\nAFK\nLounge', c, 'voice', { style: 'Index' }).names, [
    '05 ﹒ MY room',
    '06 ﹒ STUDY',
    '07 ﹒ AFK',
    '08 ﹒ Lounge',
  ])
  assert(!suggestions('text', { ...c, access: 'private' }).includes('staff-chat'))
  assert.deepEqual(
    missingIdeas(['clips', 'photos'], '', category(['show-clips']), 'text', {
      style: 'Custom',
      pattern: 'show-{name}',
    }),
    ['photos'],
  )
  assert.equal(channelSets('text', { ...c, name: 'Community Support' })[0].title, 'Support')
  assert.equal(channelSets('text', { ...c, access: 'private' })[0].title, 'Staff')
  assert(!channelSets('text', c).some((set) => set.title === 'Staff'))
})

test('all channel sets work with all built-in styles and leave the destination untouched', () => {
  const c = category()
  for (const kind of types) {
    const sets = channelSets(kind, c)
    assert(sets.length >= 2)
    for (const set of sets)
      for (const style of styles) {
        const missing = missingIdeas(set.names, '', c, kind, { style })
        assert.deepEqual(missing, set.names)
        const names = createNames(missing.join('\n'), c, kind, { style })
        assert.deepEqual(names.duplicates, [])
        assert.deepEqual(missingIdeas(set.names, '', category(names.names), kind, { style }), [])
      }
  }
  assert.deepEqual(c.channels, [])
})
