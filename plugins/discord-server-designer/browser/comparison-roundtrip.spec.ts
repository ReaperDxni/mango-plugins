import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const id = (n:number) => String(10000000000000000000n + BigInt(n))
const pair = (resourceId:string, n:number) => ({resourceId, discordId:id(n)})
const file = (data:unknown) => ({name:'sample.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(data))})
const button = (page:Page,name:string) => page.getByRole('button',{name, exact:true})

async function start(page:Page, roles:unknown[], categories:unknown[], state:object, links:unknown[]) {
  await page.goto('/')
  await page.context().setOffline(true)
  await page.getByTitle('Import configuration').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Configuration JSON',{exact:true}).fill(JSON.stringify({
    version:1, server:{name:'Workshop',description:''}, roles, categories,
  }))
  await dialog.getByRole('button',{name:'Import project'}).click()
  await button(page,'Compare server').click()
  const guildId = id(999)
  const capture = {version:1, kind:'discord-observation', guildId, name:'Workshop preview',
    approximateMembers:42, capturedAt:'2026-01-01T10:20:30.000Z',
    state:{guild:'offline-guild',bot:'offline-bot',...state}}
  await page.getByLabel('Discord capture',{exact:true}).setInputFiles(file(capture))
  await expect(page.getByText('Confirmed · 0')).toBeVisible()
  const bindings = {version:1, kind:'discord-bindings', guildId, links}
  await page.getByLabel('Server links',{exact:true}).setInputFiles(file(bindings))
  await expect(page.getByText('Confirmed · '+links.length,{exact:true})).toBeVisible()
  return {bindings,capture}
}

async function download(page:Page, name:string) {
  const wait = page.waitForEvent('download')
  await button(page,name).click()
  return readFile(await (await wait).path(),'utf8')
}

test('permission targets keep both Discord IDs and identify an unlinked draft role offline', async ({page})=>{
  const {capture} = await start(page,[{id:'coach',name:'Coach'},{id:'guide',name:'Guide'}],
    [{id:'hall',name:'Hall',access:'private',roles:['coach','guide'],channels:[]}], {
      roles:[1,2].map(n=>({id:id(n),name:'Coach',managed:false})),
      channels:[{id:id(3),name:'Hall',type:4,permission_overwrites:[
        {type:0,id:id(1),allow:'1024',deny:'0'}, {type:0,id:id(2),allow:'0',deny:'2048'},
      ]}],
    },[pair('coach',2),pair('hall',3)])
  await page.setViewportSize({width:390,height:960})
  await button(page,'Show comparison').press('Enter')
  const row = page.locator('.comparison details').filter({hasText:'permissions'})
  await row.locator('summary').press('Enter')
  const before = row.locator('pre').first(), after = row.locator('pre').last()
  for (const n of [1,2]) await expect(before).toContainText('Coach · '+id(n))
  await expect(after).toContainText('Coach · '+id(2))
  await expect(after).toContainText('Guide · Draft ID guide')
  await expect(after).not.toContainText('local-')
  await page.getByLabel('Search differences').fill('nothing matches')
  await button(page,'Preview report').press('Enter')
  for (const format of ['Markdown','JSON']) {
    await page.getByLabel('Report format').selectOption({label:format})
    const report = await download(page,'Download '+format)
    for (const n of [1,2]) expect(report).toContain('Coach · Discord ID '+id(n))
    expect(report).toContain('Guide · Draft ID guide')
  }
  await button(page,'Review links').press('Enter')
  await page.getByLabel('Discord capture',{exact:true}).setInputFiles(file({...capture,state:{
    ...capture.state, roles:[{id:id(4),name:'Coach',managed:false}],
    channels:[{id:id(3),name:'Hall',type:4,permission_overwrites:[]}],
  }}))
  await expect(page.locator('.outdated-link button')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(button(page,'Link Coach')).toBeVisible()
  expect(JSON.parse(await download(page,'Export links')).links).toEqual([pair('hall',3)])
})

test('125 links round-trip and filtered downloads retain all 96 changes across projects', async ({page})=>{
  const roles = Array.from({length:25},(_,n)=>({id:'role'+n,name:'Team '+n}))
  const categories = Array.from({length:4},(_,i)=>({
    id:'group'+i,name:'Group '+i,access:'standard',roles:[],
    channels:Array.from({length:24},(_,j)=>({id:'room'+i+'-'+j,name:'room-'+j,type:'text',slowmode:5})),
  }))
  const links = roles.map((role,n)=>pair(role.id,n))
  const channels = categories.flatMap((group,i)=>{
    const parent = 250 + i*50
    links.push(pair(group.id,parent))
    return [{id:id(parent),name:group.name,type:4,permission_overwrites:[]},
      ...group.channels.map((ch,j)=>{
        const n = parent+j+1
        links.push(pair(ch.id,n))
        return {id:id(n),name:ch.name,type:0,parent_id:id(parent),permission_overwrites:[]}
      })]
  })
  const {bindings,capture} = await start(page,roles,categories,{
    roles:roles.map(({name},n)=>({id:id(n),name,managed:false})),channels,
  },links)
  const exported = await download(page,'Export links')
  expect(JSON.parse(exported)).toEqual(bindings)
  await button(page,'Show comparison').click()
  await page.getByLabel('Search differences').fill('room3-23')
  await expect(page.getByRole('status')).toContainText('1 of 96 shown')
  await button(page,'Preview report').click()
  const markdown = await download(page,'Download Markdown')
  expect(markdown.match(/^### settings /gm)).toHaveLength(96)
  await page.getByLabel('Report format').selectOption('json')
  const report = JSON.parse(await download(page,'Download JSON'))
  expect(report.summary.confirmedLinks).toBe(125)
  expect(report.changes.map((item:{resourceId:string})=>item.resourceId)).toEqual(
    categories.flatMap(group=>group.channels.map(ch=>ch.id)))
  await page.getByTitle('Switch project').click()
  await page.getByRole('dialog').getByText('Duplicate current project').click()
  await button(page,'Compare server').click()
  await expect(button(page,'Try an example')).toBeVisible()
  await expect(page.getByLabel('Report preview')).toHaveCount(0)
  await page.getByLabel('Discord capture',{exact:true}).setInputFiles(file(capture))
  await expect(page.getByText('Confirmed · 0')).toBeVisible()
  await page.getByLabel('Server links',{exact:true}).setInputFiles(file(JSON.parse(exported)))
  await expect(page.getByText('Confirmed · 125')).toBeVisible()
  await button(page,'Show comparison').click()
  await expect(page.getByLabel('Search differences')).toHaveValue('')
  await expect(page.getByRole('status')).toContainText('96 of 96 shown')
})
