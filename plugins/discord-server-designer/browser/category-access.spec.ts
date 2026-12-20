import { test, expect } from '@playwright/test'

test('explains category presets and starts fresh in a different project on a narrow screen', async ({page}) => {
  await page.goto('/')
  const dialog = page.getByRole('dialog')
  const button = (name:string) => page.getByRole('button', {name, exact:true})
  await button('Access matrix').click()
  await button('Staff · Member · Hidden').click()
  await expect(dialog).toContainText('This role is not selected.')
  await button('Staff · Moderator · Post').click()
  await expect(dialog).toContainText('This role is selected.')
  await button('Start Here · @everyone · Read').click()
  await expect(dialog).toContainText('Only selected roles can post.')
  await button('Community · Moderator · Post').click()
  await expect(dialog).toContainText('ignores saved role selections')
  await page.keyboard.press('Escape')

  await page.getByTitle('Import configuration').click()
  const draft = {
    version:1, server:{name:'Workshop',description:''},
    roles:Array.from({length:6}, (_, i) => ({id:'r'+i,name:'Group '+i})),
    categories:['Club','Club ','Club · c0'].map((name,i) => ({
      id:'c'+i,name,access:'private',roles:i ? ['r5'] : [],channels:[],
    })),
  }
  await dialog.getByLabel('Configuration JSON',{exact:true}).fill(JSON.stringify(draft))
  await button('Import project').click()
  await expect(dialog).toBeHidden()
  await page.setViewportSize({width:360,height:720})
  await button('Menu').click()
  await page.getByLabel('Search tasks, channels and roles').fill('Zugriffsmatrix')
  await page.keyboard.press('Enter')
  await expect(dialog).toContainText('Select a cell')
  await dialog.getByLabel('Role columns').selectOption({index:1})
  await button('Club · c0 · Group 5 · Hidden').click()
  await button('Club · c1 · Group 5 · Post').click()
  await button('Club · c0 · c2 · Group 5 · Post').click()
  await expect(dialog.locator('tbody th')).toHaveText(['Club · c0Private','Club · c1Private','Club · c0 · c2Private'])
  await expect(dialog.locator('.access-detail')).toContainText('This role is selected.')
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test('long role names leave the matrix usable at 360 by 560', async ({page}) => {
  await page.goto('/')
  const dialog = page.getByRole('dialog')
  const roles = Array.from({length:6}, (_, i) => ({id:'r'+i, name:'W'.repeat(99)+i}))
  const draft = {
    version:1, server:{name:'Workshop',description:''}, roles,
    categories:Array.from({length:10}, (_, i) => ({
      id:'c'+i, name:'Club '+i, access:'private', roles:['r4'], channels:[],
    })),
  }
  await page.getByTitle('Import configuration').click()
  await dialog.getByLabel('Configuration JSON',{exact:true}).fill(JSON.stringify(draft))
  await dialog.getByRole('button',{name:'Import project'}).click()
  await expect(dialog).toBeHidden()
  await page.setViewportSize({width:360,height:560})
  await page.getByRole('button',{name:'Access matrix'}).click()
  for (const [row, role, status] of [[0,0,'Hidden'],[9,4,'Post'],[0,5,'Hidden']] as const) {
    if (role === 5) await dialog.getByLabel('Role columns').selectOption({index:1})
    const label = 'Club '+row+' · '+roles[role]!.name+' · '+status
    await dialog.getByRole('button',{name:label,exact:true}).click()
    await expect(dialog.locator('.access-detail')).toContainText(label)
  }
})
