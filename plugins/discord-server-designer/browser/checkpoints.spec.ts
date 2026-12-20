import { test, expect } from '@playwright/test'

test('review and restore a persistent project checkpoint in one undoable edit', async ({page}) => {
  await page.goto('/')
  const dialog = page.getByRole('dialog')
  const button = (name:string) => page.getByRole('button',{name,exact:true})
  const close = () => page.keyboard.press('Escape')
  async function snapshot() {
    await page.getByTitle('Export configuration').click()
    const result = JSON.parse(await dialog.getByLabel('Export preview').inputValue())
    await close()
    return result
  }
  const original = await snapshot()
  await button('Checkpoints').click()
  await expect(button('Save checkpoint')).toBeDisabled()
  await dialog.getByLabel('Checkpoint name').fill('Community launch')
  await button('Save checkpoint').click()
  await button('Review').click()
  await expect(button('Confirm restore')).toBeDisabled()
  await close()
  const edited = structuredClone(original)
  edited.server.name = 'Community preview'
  edited.categories[0].channels[0].name = 'announcements'
  edited.categories.pop()
  const role = edited.roles[1]
  edited.categories[1].access = 'private'
  edited.categories[1].roles = [role.id]
  Object.assign(edited.categories[1].channels[0], { nsfw:true, slowmode:30 })
  await page.getByTitle('Edit configuration JSON').click()
  await dialog.getByLabel('Configuration JSON', {exact:true}).fill(JSON.stringify(edited))
  await button('Validate and apply').click()
  await expect(page.getByText('Saved locally',{exact:true})).toBeVisible()
  await page.reload()
  await button('Checkpoints').click()
  await expect(dialog).toContainText('Community launch')
  await button('Review').click()
  await expect(dialog).toContainText('Rename server from Community preview')
  await expect(dialog).toContainText('Add category')
  await expect(dialog).toContainText('access from Private to Public')
  await expect(dialog).toContainText(`selected roles from ${role.name} (${role.id}) to none`)
  await expect(dialog).toContainText('age restriction from On to Off')
  await expect(dialog).toContainText('slowmode from 30 seconds to Off')
  await button('Cancel').click()
  await close()
  expect(await snapshot()).toEqual(edited)
  await page.setViewportSize({width:360,height:720})
  await button('Checkpoints').click()
  await button('Review').click()
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await button('Confirm restore').click()
  await page.setViewportSize({width:1280,height:800})
  expect(await snapshot()).toEqual(original)
  await page.getByTitle('Undo').click()
  expect(await snapshot()).toEqual(edited)
  await page.getByTitle('Switch project').click()
  await dialog.getByText('Duplicate current project').click()
  await button('Checkpoints').click()
  await expect(dialog).toContainText('No checkpoints in this project')
})

test('Sicherungspunkt opens checkpoints and a failed write leaves only the previous save', async ({page}) => {
  await page.goto('/')
  const dialog = page.getByRole('dialog')
  const button = (name:string) => page.getByRole('button',{name,exact:true})
  const snapshot = async () => {
    await page.getByTitle('Export configuration').click()
    const value = await dialog.getByLabel('Export preview').inputValue()
    await page.keyboard.press('Escape')
    return value
  }
  const original = await snapshot()
  await button('Find a task').click()
  const search = page.getByLabel('Search tasks, channels and roles')
  await search.fill('Sicherungspunkt')
  await search.press('Enter')
  await expect(dialog).toHaveAccessibleName('Checkpoints')
  const name = dialog.getByLabel('Checkpoint name')
  await name.fill('First save')
  await button('Save checkpoint').click()
  await expect(dialog).toContainText('Checkpoint saved locally.')
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add = function(...args) {
      const request = add.apply(this, args)
      if (this.name === 'checkpoints') this.transaction.abort()
      return request
    }
  })
  await name.fill('Failed save')
  await button('Save checkpoint').click()
  await expect(dialog).toContainText('Could not save this checkpoint')
  await expect(dialog).not.toContainText('Checkpoint saved locally.')
  await expect(dialog).not.toContainText('Failed save')
  await expect(name).toHaveValue('Failed save')
  await expect(button('Review')).toHaveCount(1)
  await page.keyboard.press('Escape')
  expect(await snapshot()).toBe(original)
  await page.reload()
  await button('Checkpoints').click()
  await expect(dialog).toContainText('First save')
  await expect(dialog).not.toContainText('Failed save')
  await expect(button('Review')).toHaveCount(1)
})

test('a failed read can be retried and a damaged checkpoint does not hide valid saves', async ({page}) => {
  await page.goto('/')
  const dialog = page.getByRole('dialog')
  const button = (name:string) => page.getByRole('button',{name,exact:true})
  await button('Checkpoints').click()
  await dialog.getByLabel('Checkpoint name').fill('Before rename')
  await button('Save checkpoint').click()
  await expect(dialog).toContainText('Checkpoint saved locally.')
  await page.keyboard.press('Escape')
  await page.getByLabel('Channel name').fill('after-save')
  await page.getByLabel('Channel name').blur()
  await page.getByTitle('Export configuration').click()
  const original = await dialog.getByLabel('Export preview').inputValue()
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    await new Promise<void>((resolve,reject) => {
      const open = indexedDB.open('discord-server-designer')
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const tx = open.result.transaction('checkpoints','readwrite')
        const table = tx.objectStore('checkpoints')
        const read = table.getAll()
        read.onsuccess = () => table.add({...read.result[0], id:'bad', name:'Damaged', config:{}})
        tx.oncomplete = () => { open.result.close(); resolve() }
        tx.onabort = () => reject(tx.error)
      }
    })
    const getAll = IDBIndex.prototype.getAll
    IDBIndex.prototype.getAll = function(...args) {
      const request = getAll.apply(this,args)
      if (this.objectStore.name === 'checkpoints') {
        IDBIndex.prototype.getAll = getAll
        this.objectStore.transaction.abort()
      }
      return request
    }
  })
  await button('Checkpoints').click()
  await expect(dialog.getByRole('alert')).toContainText('Could not load checkpoints')
  await expect(dialog).not.toContainText('Checkpoint saved locally.')
  await expect(button('Review')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await button('Checkpoints').click()
  await expect(dialog.getByRole('alert')).toContainText('Some checkpoints are invalid')
  await expect(dialog).toContainText('Before rename')
  await expect(dialog).not.toContainText('Damaged')
  await expect(button('Review')).toHaveCount(1)
  await button('Review').click()
  await expect(dialog).toContainText('after-save')
  await expect(button('Confirm restore')).toBeEnabled()
  await page.keyboard.press('Escape')
  await page.getByTitle('Export configuration').click()
  expect(await dialog.getByLabel('Export preview').inputValue()).toBe(original)
})

test('large offline import survives bulk editing, restore and reimport as an independent project', async ({page}) => {
  await page.goto('/')
  const dialog = page.getByRole('dialog')
  const button = (name:string) => page.locator('.heading, dialog[open]').getByRole('button',{name,exact:true})
  const close = () => page.keyboard.press('Escape')
  const draft = {
    version:1, server:{name:'Training campus',description:''},
    roles:Array.from({length:249},(_,i)=>({id:'r'+i,name:'Group '+i})),
    categories:Array.from({length:10},(_,i)=>({
      id:'c'+i,name:'Classroom',access:'private',roles:['r248'],
      channels:Array.from({length:49},(_,j)=>({id:'ch'+i+'-'+j,name:'room-'+i+'-'+j,type:'text'})),
    })),
  }
  async function importProject(data:unknown) {
    await page.getByTitle('Import configuration').click()
    await dialog.getByLabel('Configuration JSON',{exact:true}).fill(JSON.stringify(data))
    await button('Import project').click()
    await expect(dialog).toBeHidden()
  }
  async function snapshot() {
    await page.getByTitle('Export configuration').click()
    const result = JSON.parse(await dialog.getByLabel('Export preview').inputValue())
    await close()
    return result
  }
  await page.getByTitle('Import configuration').waitFor()
  await page.context().setOffline(true)
  await importProject(draft)
  await button('Checkpoints').click()
  await dialog.getByLabel('Checkpoint name').fill('Before training')
  await button('Save checkpoint').click()
  await expect(button('Review')).toBeVisible()
  await close()
  await button('Access matrix').click()
  await dialog.getByLabel('Role columns').selectOption({index:49})
  await button('Classroom · c9 · Group 248 · Post').click()
  await close()
  await button('Edit channels').click()
  for (const name of ['room-0-0','room-9-48']) await dialog.getByLabel(name,{exact:true}).check()
  await dialog.getByLabel('Slowmode').fill('42')
  await button('Apply changes').click()
  const edited = await snapshot()
  expect(edited.categories[0].channels[0].slowmode).toBe(42)
  expect(edited.categories[9].channels[48].slowmode).toBe(42)
  await button('Checkpoints').click()
  await button('Review').click()
  await expect(dialog).toContainText('42 seconds to Off')
  await button('Confirm restore').click()
  const restored = await snapshot()
  expect(restored).toEqual(draft)
  await importProject(restored)
  expect(await snapshot()).toEqual(draft)
  await button('Checkpoints').click()
  await expect(dialog).toContainText('No checkpoints in this project yet.')
})

test('restore identifies public and private destinations with identical names', async ({page}) => {
  await page.goto('/')
  const dialog = page.getByRole('dialog')
  const button = (name:string) => page.getByRole('button',{name,exact:true})
  const draft = {
    version:1, server:{name:'Training campus',description:''},
    roles:[{id:'coach',name:'Coach'}],
    categories:[
      {id:'lobby',name:'Training',access:'standard',roles:[],
        channels:[{id:'ch1',name:'welcome',type:'text'}]},
      {id:'staff',name:'Training',access:'private',roles:['coach'],
        channels:[{id:'ch2',name:'coach-notes',type:'text'}]},
    ],
  }
  await page.getByTitle('Import configuration').click()
  await dialog.getByLabel('Configuration JSON',{exact:true}).fill(JSON.stringify(draft))
  await button('Import project').click()
  await button('Checkpoints').click()
  await dialog.getByLabel('Checkpoint name').fill('Before training')
  await button('Save checkpoint').click()
  await expect(button('Review')).toBeVisible()
  await page.keyboard.press('Escape')
  const edited = structuredClone(draft)
  edited.categories[0].channels = edited.categories[1].channels.splice(0)
  await page.getByTitle('Edit configuration JSON').click()
  await dialog.getByLabel('Configuration JSON',{exact:true}).fill(JSON.stringify(edited))
  await button('Validate and apply').click()
  await button('Checkpoints').click()
  await button('Review').click()
  await page.setViewportSize({width:360,height:720})
  await expect(dialog.getByText('Add channel “welcome (ch1)” to “Training (lobby)” (Public)',{exact:true})).toBeVisible()
  await expect(dialog.getByText('Move channel “coach-notes (ch2)” to “Training (staff)” (Private)',{exact:true})).toBeVisible()
  expect(await dialog.locator('.bulk-review').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await button('Confirm restore').click()
  await page.setViewportSize({width:1280,height:800})
  await page.getByTitle('Export configuration').click()
  expect(JSON.parse(await dialog.getByLabel('Export preview').inputValue())).toEqual(draft)
})
