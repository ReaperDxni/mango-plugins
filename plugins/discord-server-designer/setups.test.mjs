import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, styles, templates } from './src/setups.ts'
import { format, parse } from './src/model.ts'

test('all setup and naming combinations round-trip with fresh IDs and intact role references', () => {
  for (const template of templates) for (const style of styles) {
    const layout = setup('Example', template, style)
    assert.deepEqual(parse(format(layout), '', true), layout)
    if (template === 'Empty') {
      assert.deepEqual(layout.roles, [])
      assert.deepEqual(layout.categories, [])
      continue
    }
    const another = setup('Example', template, style)
    assert.notEqual(layout.categories[0].id, another.categories[0].id)
    assert.ok(layout.categories.some(c => c.channels.some(ch => ch.name.includes('general'))))
    if (template !== 'Minimal') {
      const staff = layout.categories.find(c => c.access === 'private')
      assert.ok(staff.roles.includes(layout.roles.find(r => r.name === 'Moderator').id))
    }
  }
})
