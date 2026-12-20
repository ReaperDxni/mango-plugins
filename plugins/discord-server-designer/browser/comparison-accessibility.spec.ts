import { test, expect, type Locator, type Page } from '@playwright/test'

test.use({ viewport: { width:360, height:800 } })

const first = '123456789012345670', second = '123456789012345671'
const moderator = '123456789012345672', member = '123456789012345673'
const capture = {
  version:1, kind:'discord-observation', guildId:'123456789012345678', name:'Orbit training',
  capturedAt:'2026-01-01T10:20:30.000Z', approximateMembers:42,
  state:{ guild:'offline-guild', bot:'offline-bot', channels:[], roles:[
    { id:first, name:'Admin', managed:false }, { id:second, name:'Admin', managed:false },
    { id:moderator, name:'Moderator', managed:false }, { id:member, name:'Member', managed:false },
    { id:'123456789012345674', name:'Long'.repeat(25), managed:false },
  ] },
}
const button = (page:Page, name:string|RegExp) => page.getByRole('button',{name, exact:true})

async function tabTo(page:Page, target:Locator, backwards=false) {
  await expect(target).toBeVisible()
  for (let i=0; i<35; i++) {
    if (await target.evaluate(el=>el===document.activeElement)) return
    await page.keyboard.press(backwards ? 'Shift+Tab' : 'Tab')
  }
  await expect(target).toBeFocused()
}
async function load(page:Page, data:unknown, links=false) {
  const chooser = page.waitForEvent('filechooser',{timeout:5000})
  await tabTo(page,button(page,links?'Load links':'Load capture'),true)
  await page.keyboard.press('Enter')
  await (await chooser).setFiles({name:'sample.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))})
}
async function fits(page:Page) {
  const regions = page.locator('.comparison :is(.admin-body,.admin-box,.link-list,.match,.outdated-link,details,pre,textarea)')
  expect(await regions.evaluateAll(nodes=>nodes.filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className))).toEqual([])
}

test.beforeEach(async ({page})=>{
  await page.goto('/')
  await tabTo(page,button(page,'Menu'))
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Search tasks, channels and roles')).toBeFocused()
  await page.keyboard.type('Serververgleich')
  await page.keyboard.press('Enter')
  await tabTo(page,button(page,'Load capture'))
})

test('review candidates, cancel and confirm by ID, then repair outdated links individually', async ({page})=>{
  const key = (name:string)=>page.keyboard.press(name)
  const filter = page.getByLabel('Filter draft items')
  const choose = button(page,/^Choose match for Admin · /)
  const match = page.getByLabel(/^Match Admin · /)
  await load(page,capture)
  await expect(filter).toBeFocused()
  await expect(button(page,'Link Admin')).toHaveCount(0)
  await tabTo(page,choose)
  await key('Enter')
  await expect(match).toBeFocused()
  await key('1')
  await expect(match).toHaveValue(first)
  await expect(page.getByText('Confirmed · 0')).toBeVisible()
  await key('Escape')
  await expect(choose).toBeFocused()
  await key('Enter')
  await expect(match).toHaveValue('')
  await key('ArrowDown')
  await expect(match).toHaveValue(first)
  await key('Escape')
  await expect(choose).toBeFocused()
  await expect(page.getByText('Confirmed · 0')).toBeVisible()
  await key('Enter')
  await key('End')
  await fits(page)
  await key('Home')
  await key('ArrowDown')
  await key('ArrowDown')
  await expect(match).toHaveValue(second)
  await key('Enter')
  await expect(choose).toBeFocused()
  await expect(page.getByRole('status')).toContainText(second)
  await tabTo(page,button(page,/^Unlink Admin · /),true)
  await key('Enter')
  await expect(choose).toBeFocused()
  await key('Enter')
  await key('ArrowDown')
  await key('Enter')
  await expect(choose).toBeFocused()
  await tabTo(page,button(page,'Link Moderator'),true)
  await key('Enter')
  await expect(button(page,/^Choose match for Moderator/)).toBeFocused()
  await tabTo(page,page.getByRole('checkbox',{name:/Select Member/}),true)
  await key('Space')
  await tabTo(page,button(page,/^Choose match for Member/))
  await key('Enter')
  await expect(button(page,'Confirm selected (0)')).toBeDisabled()
  await key('Escape')
  await expect(page.getByRole('checkbox',{name:/Select Member/})).toBeChecked()
  await tabTo(page,button(page,'Confirm selected (1)'),true)
  await key('Enter')
  await expect(filter).toBeFocused()
  await expect(page.getByText('Confirmed · 3')).toBeVisible()
  await load(page,{...capture,state:{...capture.state,roles:capture.state.roles.slice(3)}})
  const stale = page.locator('.outdated-link button')
  await expect(stale).toHaveCount(2)
  await expect(stale.first()).toBeFocused()
  await fits(page)
  await key('Enter')
  await expect(stale).toHaveCount(1)
  await expect(stale).toBeFocused()
  await key('Enter')
  await expect(filter).toBeFocused()
  await expect(page.getByText('Confirmed · 1')).toBeVisible()
  await expect(page.locator('.match').filter({hasText:'Linked'})).toContainText(member)
})

test('failed imports keep the capture, filters reset and report Escape returns focus', async ({page})=>{
  const key = (name:string)=>page.keyboard.press(name)
  await load(page,{})
  const alert = page.locator('.comparison').getByRole('alert')
  await expect(alert).toBeFocused()
  await load(page,{...capture,name:'Orbit'.repeat(20)})
  await expect(page.getByLabel('Filter draft items')).toBeFocused()
  await load(page,{},true)
  await expect(alert).toBeFocused()
  await expect(alert).toContainText('Previous comparison retained')
  await tabTo(page,button(page,'Show comparison'))
  await key('Enter')
  await expect(page.getByRole('heading',{name:/Differences ·/})).toBeFocused()
  await key('Tab')
  const search = page.getByLabel('Search differences')
  await expect(search).toBeFocused()
  await page.keyboard.type('no results')
  await expect(page.getByRole('status')).toContainText('0 of')
  await tabTo(page,button(page,'Reset filters'))
  await key('Enter')
  await expect(search).toBeFocused()
  await tabTo(page,page.locator('.comparison summary').first())
  await key('Enter')
  await expect(page.locator('.comparison details[open]')).toHaveCount(1)
  await fits(page)
  const preview = button(page,'Preview report')
  await tabTo(page,preview,true)
  await key('Enter')
  await expect(page.getByLabel('Report format')).toBeFocused()
  await key('ArrowDown')
  await key('Tab')
  await expect(page.getByLabel('Report preview')).toBeFocused()
  await expect(page.getByLabel('Report preview')).toHaveValue(/discord-comparison-report/)
  await fits(page)
  await key('Escape')
  await expect(preview).toBeFocused()
  await key('Tab')
  await key('Enter')
  await expect(page.getByLabel('Filter draft items')).toBeFocused()
})
