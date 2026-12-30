import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activate } from './main.js'
test('built module registers a restorable native tab and all entry points', () => {
  let project = null
  const registered = {},
    opened = [],
    messages = []
  const reg = (key) => ({ register: (item) => (registered[key] = item) })
  activate({
    vue: { defineComponent: (x) => x },
    onBeforeClose() {},
    workspace: { activeProject: () => project },
    commands: reg('command'),
    chat: { slashCommands: reg('slash') },
    ui: {
      navItems: reg('nav'),
      tabs: { ...reg('tab'), open: (...args) => opened.push(args) },
      toast: (m) => messages.push(m),
    },
  })
  assert.equal(registered.tab.restore, true)
  registered.command.run()
  assert.equal(messages.length, 1)
  assert.equal(opened.length, 0)
  project = '/open'
  for (const item of ['nav', 'command', 'slash']) registered[item].run()
  assert.equal(opened.length, 3)
  assert.ok(opened.every(([id, opts]) => id === registered.tab.id && opts.key === 'main'))
})

test('the designer command and tab still work when another plugin owns /discord', () => {
  const slash = new Map()
  const opened = []
  const messages = []
  const noop = { register() {} }
  activate({
    vue: { defineComponent: (x) => x },
    onBeforeClose() {},
    workspace: { activeProject: () => '/open' },
    commands: noop,
    chat: {
      onTurnEnd() {},
      slashCommands: {
        register(cmd) {
          if (cmd.name === 'discord') throw Error('Name taken')
          slash.set(cmd.name, cmd)
        },
      },
    },
    ui: {
      navItems: noop,
      tabs: { ...noop, open: (id) => opened.push(id) },
      toast: (m) => messages.push(m),
    },
  })
  slash.get('discord-designer').run()
  assert.deepEqual(opened, ['designer'])
  assert.match(messages[0].title, /discord-designer/)
})
