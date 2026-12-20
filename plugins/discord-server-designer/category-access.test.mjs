import test from 'node:test'
import assert from 'node:assert/strict'
import { matrix, simulate } from './engine/core/simulator.ts'
import { categoryAccess } from './src/categoryAccess.ts'
import { validate } from './src/model.ts'

function example(roles) {
  return validate({
    version: 1,
    server: { name: 'Workshop', description: '' },
    roles: [{ id: 'r1', name: 'Hosts' }, { id: 'r2', name: 'Guests' }],
    categories: ['standard', 'announcements', 'private'].map(access => ({
      id: access, name: access, access, roles: [...roles], channels: [],
    })),
  })
}

const rules = {
  standard: /Public ignores saved role selections.*everyone can read and post/i,
  announcements: /Read only.*everyone read.*only selected roles can post/i,
  private: /private preset hides.*only selected roles.*read and post/i,
}

for (const roles of [['r2'], []]) {
  test('category access matches the offline matrix with ' + (roles.length ? 'one selected role' : 'no selected roles'), async () => {
    const draft = example(roles)
    const before = structuredClone(draft)
    const preview = draft.categories.map(category => {
      const everyone = categoryAccess(category)
      const guest = categoryAccess(category, 'r2')
      const host = categoryAccess(category, 'r1')
      for (const result of [everyone, host, guest]) assert.match(result.reason, rules[category.access])
      assert.match(everyone.reason, /@everyone alone/)
      assert.match(host.reason, /role is not selected/)
      assert.match(guest.reason, roles.length ? /role is selected/ : /role is not selected/)
      return { name: category.name, access: [everyone.status, host.status, guest.status] }
    })
    assert.deepEqual(draft, before)
    assert.deepEqual(preview, [
      { name: 'standard', access: ['Post', 'Post', 'Post'] },
      { name: 'announcements', access: ['Read', 'Read', roles.length ? 'Post' : 'Read'] },
      { name: 'private', access: ['Hidden', 'Hidden', roles.length ? 'Post' : 'Hidden'] },
    ])
    const { state } = await simulate(draft)
    assert.deepEqual(preview, matrix(state))
  })
}

test('renaming roles and categories preserves access by ID when a saved selection becomes active', () => {
  const { roles, categories: [category] } = example(['r2'])
  const [host, guest] = roles
  const before = categoryAccess(category, guest.id)
  guest.name = 'Helpers'
  host.name = 'Guests'
  category.name = 'Planning'
  assert.deepEqual(categoryAccess(category, guest.id), before)
  category.access = 'private'
  assert.equal(categoryAccess(category, guest.id).status, 'Post')
  assert.equal(categoryAccess(category, host.id).status, 'Hidden')
  assert.deepEqual(category.roles, ['r2'])
})
