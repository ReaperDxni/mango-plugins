import { test, expect } from '@playwright/test'

test('previews combined channel edits, preserves IDs and restores everything in one step', async ({page}) => {
  await page.goto('/')
  const dialog = page.getByRole('dialog')
  const button = (name:string) => page.getByRole('button',{name,exact:true})
  async function snapshot() {
    await page.getByTitle('Export configuration').click()
    const result = JSON.parse(await dialog.getByLabel('Export preview').inputValue())
    await page.keyboard.press('Escape')
    return result
  }
  const original = await snapshot()
  await button('Edit channels').click()
  await dialog.getByLabel('general',{exact:true}).check()
  await dialog.getByLabel('rules',{exact:true}).check()
  await expect(button('Apply changes')).toBeDisabled()
  await dialog.getByLabel('Move to category').selectOption({label:'Staff (Private)'})
  await dialog.getByLabel('Slowmode').fill('21601')
  await expect(button('Apply changes')).toBeDisabled()
  await dialog.getByLabel('Slowmode').fill('15')
  await dialog.getByLabel('Age restriction').selectOption('on')
  await expect(dialog).toContainText('Preview · 2 changed')
  await expect(dialog).toContainText('Community (Public) → Staff (Private)')
  await button('Apply changes').click()
  const expected = structuredClone(original)
  for (const cat of expected.categories.slice(0,2)) {
    const index = cat.channels.findIndex((ch:{name:string}) => ['rules','general'].includes(ch.name))
    expected.categories[3].channels.push({...cat.channels.splice(index,1)[0],slowmode:15,nsfw:true})
  }
  expect(await snapshot()).toEqual(expected)
  await page.getByTitle('Undo').click()
  expect(await snapshot()).toEqual(original)
  await page.getByTitle('Redo').click()
  expect(await snapshot()).toEqual(expected)
  await button('Edit channels').click()
  await dialog.getByLabel('general',{exact:true}).check()
  await dialog.getByLabel('Slowmode').fill('0')
  await button('Cancel').click()
  expect(await snapshot()).toEqual(expected)
  await page.getByTitle('Switch project').click()
  await dialog.getByText('Duplicate current project').click()
  await page.setViewportSize({width:360,height:720})
  await button('Edit channels').click()
  await expect(dialog).toContainText('0 selected')
  await dialog.getByLabel('general',{exact:true}).check()
  await dialog.getByLabel('Slowmode').fill('0')
  await expect(dialog).toContainText('Slowmode 15s → 0s')
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await button('Apply changes').click()
  await expect(dialog).toBeHidden()
})

test('distinguishes collapsed names and validates raw slowmode before preview', async ({page}) => {
  await page.goto('/')
  const dialog = page.getByRole('dialog')
  const data = {
    version: 1, server: {name: 'Workshop', description: ''}, roles: [],
    categories: [
      {id: 'team-a', name: 'Staff', access: 'standard', roles: [], channels: [
        {id: 'chat-a', name: 'room', type: 'text', slowmode: 15},
        {id: 'chat-b', name: 'room ', type: 'text'},
        {id: 'chat-c', name: 'meeting  room', type: 'text'},
        {id: 'chat-d', name: 'meeting room', type: 'text'},
      ]},
      {id: 'team-c', name: 'Staff · team-a', access: 'standard', roles: [], channels: []},
      {id: 'team-b', name: 'Staff ', access: 'standard', roles: [], channels: []},
    ],
  }
  await page.getByTitle('Import configuration').click()
  await dialog.getByLabel('Configuration JSON', {exact:true}).fill(JSON.stringify(data))
  await dialog.getByRole('button', {name:'Import project'}).click()
  await page.getByRole('button', {name:'Edit channels', exact:true}).click()
  const destination = dialog.getByLabel('Move to category')
  await expect(destination.locator('option')).toHaveText([
    'Keep current categories', 'Staff · team-a (Public)', 'Staff · team-a · team-c (Public)', 'Staff · team-b (Public)',
  ])
  await expect(dialog.locator('.bulk-list small')).toHaveText(['chat-a','chat-b','chat-c','chat-d'])
  await dialog.getByRole('checkbox', {name:/room.*chat-a/}).check()
  await destination.selectOption('team-b')
  await expect(dialog.locator('.bulk-review')).toContainText('Staff · team-a (Public) → Staff · team-b (Public)')
  const slowmode = dialog.getByLabel('Slowmode')
  const apply = dialog.getByRole('button', {name:'Apply changes'})
  for (const raw of ['1e-400', '0x10', '1.0', '1e2', '+2', ' ', ' 5', '0b10']) {
    await slowmode.fill(raw)
    await expect(dialog.getByRole('status')).toContainText('digits only')
    await expect(apply).toBeDisabled()
  }
  for (const raw of ['0','21600']) {
    await slowmode.fill(raw)
    await expect(dialog).toContainText('Slowmode 15s → ' + raw + 's')
    await expect(apply).toBeEnabled()
  }
  await slowmode.fill('')
  await expect(dialog.locator('.bulk-review')).not.toContainText('Slowmode')
  await apply.click()
  await page.getByTitle('Export configuration').click()
  const result = JSON.parse(await dialog.getByLabel('Export preview').inputValue())
  expect(result.categories[2].channels).toEqual([data.categories[0].channels[0]])
  expect(result.categories[2].name).toBe('Staff ')
})
