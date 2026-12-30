import { test, expect, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const workspace = (page: Page) => page.locator('.workspace-trigger')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function changeDisk(page: Page, name: string, notify = true) {
  await page.evaluate(
    ({ name, notify }) => {
      const host = (window as any).host
      const config = JSON.parse(host.files['/active/data/community.json'])
      config.categories[0].text = [name]
      host.files['/active/data/community.json'] = JSON.stringify(config)
      if (notify) host.change('/active')
    },
    { name, notify },
  )
}
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => {
    throw e
  })
  await page.goto('/')
  await expect(page.getByText('Saved locally')).toBeVisible()
  await page.evaluate(
    async (code) => {
      const vue = await import('/node_modules/.vite/deps/vue.js')
      const plugin = await import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))
      const noop = { register() {} }
      const host = ((window as any).host = {
        files: {
          '/active/data/community.json': JSON.stringify({
            roles: ['Coach'],
            categories: [{ name: 'Club', access: 'private', roles: ['Coach'], text: ['training'] }],
          }),
          '/active/invalid.json': '{"version":222}',
        },
        root: '/active',
        writes: [],
        docs: {},
        backups: {},
        checkpoints: {},
        storage: {},
        reads: [],
      })
      let tab
      plugin.activate({
        vue,
        onBeforeClose() {},
        commands: noop,
        chat: { slashCommands: noop },
        ui: {
          tabs: {
            register(t) {
              tab = t
            },
          },
          navItems: noop,
        },
        storage: { get: (key) => host.storage[key], set: (key, id) => (host.storage[key] = id) },
        workspace: {
          activeProject: () => host.root, openFile: (path) => (host.opened = path),
          onProjectChange(fn) {
            host.projectChanged = fn
            return { dispose() { host.projectChanged = null } }
          },
        },
        git: {
          async refresh(root) {
            host.git = root
          },
        },
        files: {
          onChange(fn) {
            host.change = fn
            return {
              dispose() {
                host.change = null
              },
            }
          },
          async list(path) {
            if (path === host.root + '/config') return Object.keys(host.files)
              .filter(file => file.startsWith(path + '/'))
              .map(file => ({ name: file.slice(path.length + 1), isDir: false }))
            if (path === host.root+'/observations') return [
              {name:'before.observation.json',isDir:false},{name:'../secret.observation.json',isDir:false},
              {name:'wrong.json',isDir:false},{name:'folder.observation.json',isDir:true}]
            if (path === host.root && host.files[path + '/discord-designer.json'])
              return [{ name: 'discord-designer.json', isDir: false }, { name: 'config', isDir: true }]
            return path === '/active'
              ? [
                  { name: 'data', isDir: true },
                  { name: 'invalid.json', isDir: false },
                  { name: '../secret.json', isDir: false },
                ]
              : [{ name: 'community.json', isDir: false }]
          },
          async read(path) {
            host.reads.push(path)
            if (path === host.unreadable) throw Error('Synthetic host error')
            if (host.hold === path) {
              host.hold = null
              await new Promise(resolve => { host.resume = resolve })
            }
            if (!Object.hasOwn(host.files, path)) throw Error('Missing')
            const text = host.files[path]
            // Return the bytes just written, then change the file before the final project read.
            if (host.afterVerification && path === host.root + '/config/bot.json' && host.writes.includes(path)) {
              if (host.afterVerification === 'missing') delete host.files[path]
              else host.files[path] = '{'
              host.afterVerification = null
            }
            return text
          },
          async write(path, value) {
            host.writes.push(path)
            host.files[path] = value
            if (host.withdrawOnWrite && path === host.root + '/config/bot.json') {
              const marker = host.root + '/discord-designer.json'
              host.files[marker] = JSON.stringify({...JSON.parse(host.files[marker]),botManagement:false})
              if (host.withdrawOnWrite === 'unverified') host.unreadable = path
            }
            host.change(host.root)
          },
        },
        data: {
          async get(collection,id) {
            if (collection!=='simulations') throw Error('Wrong collection')
            return structuredClone(host.backups[id] ?? null)
          },
          async list(collection) {
            if (collection.startsWith('checkpoints-')) return structuredClone(Object.values(host.checkpoints[collection] ?? {}))
            return structuredClone(Object.values(host.docs))
          },
          async write([op]) {
            if (op.collection.startsWith('checkpoints-')) {
              const points = host.checkpoints[op.collection] ??= {}
              if (op.expectedRev !== 0 || points[op.id]) throw Error('Conflict')
              return [points[op.id] = { rev: 1, data: structuredClone(op.data) }]
            }
            if (op.collection==='simulations') {
              const old = host.backups[op.id]
              if (op.expectedRev!==(old?.rev ?? 0)) throw Error('Conflict')
              const next = { rev:op.expectedRev+1, data:structuredClone(op.data) }
              if (op.op==='delete') delete host.backups[op.id]
              else host.backups[op.id] = next
              return [next]
            }
            const doc = (host.docs[op.id] = { rev: op.expectedRev + 1, data: structuredClone(op.data) })
            return [doc]
          },
        },
      })
      document.body.replaceChildren(document.createElement('main'))
      host.mount = () => {
        host.app?.unmount()
        host.app = vue.createApp(tab.view.component, { ctx: { projectPath: host.root } })
        host.app.mount('main')
      }
      host.mount()
    },
    await readFile('main.js', 'utf8'),
  )
  await workspace(page).click()
})
async function pick(page: Page) {
  await button(page, 'data').click()
  await button(page, 'community.json').click()
  await expect(page.getByLabel('Channel name')).toHaveValue('training')
  await expect(workspace(page)).toHaveText('Linked')
}
async function openManagement(page: Page, missingRule = false) {
  await page.evaluate(missingRule => {
    const h = (window as any).host
    h.root = '/projects/Orbit'
    const put = (name:string, data:unknown) => h.files[h.root+'/'+name+'.json'] = JSON.stringify(data)
    put('discord-designer', { autoLink:true, botManagement:true, administration:{staffRoleIds:['guides']} })
    put('config/server', {
      version:1, server:{name:'Orbit Workshop',description:''},
      roles:[{id:'guides',name:'Guides'},{id:'member',name:'Member'}],
      categories:[{id:'public',name:'Community',access:'standard',roles:[],
        channels:[{id:'lobby',name:'lobby',type:'text'},{id:'rules',name:'rules',type:'text'}]}],
    })
    put('config/community', { version:1, welcome:{channelId:'lobby',template:'Welcome {member}!'},
      verification:missingRule ? undefined : {roleId:'member',rulesChannelId:'rules'} })
    put('config/permissions', { version:1,everyone:['ViewChannel','ReadMessageHistory'],
      roles:[{id:'@bot',permissions:['ManageRoles']},{id:'guides',permissions:[]},{id:'member',permissions:[]}],
      members:[{id:'visitor',roleIds:[]},{id:'guide',roleIds:['guides']}],overwrites:[] })
    put('config/bot', { version:1, modules:{welcome:true,verification:!missingRule,tickets:false,
      moderation:true,events:true,polls:true,playtesting:true} })
    h.mount()
  }, missingRule)
  await expect(button(page,'Bot Management')).toBeVisible()
}

async function changeBotAccess(page: Page, manageRoles: boolean, conflict = false) {
  await page.evaluate(({manageRoles,conflict}) => {
    const h = (window as any).host
    const path = h.root + '/config/permissions.json'
    const fixture = JSON.parse(h.files[path])
    fixture.everyone = ['ViewChannel','ReadMessageHistory','SendMessages']
    fixture.roles[0].permissions = manageRoles ? ['ManageRoles'] : []
    h.files[path] = JSON.stringify(fixture)
    if (conflict) {
      const file = h.root + '/config/bot.json'
      const config = JSON.parse(h.files[file])
      config.modules.polls = false
      h.files[file] = JSON.stringify(config)
    }
  }, {manageRoles,conflict})
  await page.locator('.bot-management').getByRole('button',{name:'Reload'}).click()
}

async function pauseExercise(page:Page) {
  await openManagement(page)
  await button(page,'Onboarding').click()
  await page.getByLabel('Message template').fill('Welcome to Orbit, {member}!')
  await page.getByLabel('Act as',{exact:true}).selectOption('guide')
  await button(page,'Advance').click()
  await button(page,'Bot Management').click()
  await changeBotAccess(page,false)
  await expect(page.locator('.bot-delivery')).toContainText('No server grant for ManageRoles')
  await button(page,'Check permissions').click()
  await expect(page.getByRole('alert')).toContainText('Project permissions changed')
}

test('permission refresh keeps onboarding available through a confirmed exercise restart', async ({page}) => {
  await pauseExercise(page)
  await button(page,'Unsaved onboarding draft').click()
  const template = page.getByLabel('Message template')
  await expect(template).toHaveValue('Welcome to Orbit, {member}!')
  await expect(page.getByLabel(/Accept #rules/)).toHaveCount(0)
  await template.fill('Revised greeting for {member}')
  const download = page.waitForEvent('download')
  await button(page,'Export community.json').click()
  const exported = JSON.parse(await readFile(await (await download).path(),'utf8'))
  expect(exported.welcome.template).toBe('Revised greeting for {member}')
  await button(page,'Restart exercise').click()
  await button(page,'Cancel').click()
  await expect(page.locator('.admin-tools')).toContainText('10 min')
  await button(page,'Restart exercise').click()
  await button(page,'Confirm restart').click()
  await expect(page.locator('.admin-tools')).toContainText('0 min')
  await expect(button(page,'Advance')).toBeVisible()
  await expect(template).toHaveValue('Revised greeting for {member}')
  await expect(page.getByText('Role assignment blocked in this simulation.')).toBeVisible()
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
})

test('permission refresh exposes the current audit and only authorized backups of paused actions', async ({page}) => {
  await pauseExercise(page)
  const actor = page.getByLabel('Act as',{exact:true})
  await expect(actor).toHaveValue('guide')
  await expect(button(page,'Advance')).toHaveCount(0)
  await page.getByLabel('Preview adding a role').selectOption('member')
  await expect(page.getByText('Bot blocked · No server grant for ManageRoles')).toBeVisible()
  await button(page,'Compare profiles').click()
  await expect(page.getByRole('table',{name:'View channel'})).toBeVisible()
  await button(page,'Progress').click()
  const dialog = page.getByRole('dialog',{name:'Simulation progress'})
  await expect(dialog).toContainText('Clock +10 min')
  await button(page,'Save locally').click()
  await expect(dialog).toContainText('Progress saved in Mango.')
  for (const action of ['Resume saved','Import simulation','Remove local save'])
    await expect(button(page,action)).toHaveCount(0)
  const download = page.waitForEvent('download')
  await button(page,'Export simulation').click()
  const saved = JSON.parse(await readFile(await (await download).path(),'utf8'))
  expect(saved.actions).toEqual([['clock.advance','guide',10]])
  await page.keyboard.press('Escape')
  await actor.selectOption('visitor')
  await expect(button(page,'Progress')).toHaveCount(0)
  await actor.selectOption('guide')
  await expect(button(page,'Progress')).toBeVisible()
  await page.evaluate(() => {
    const h = (window as any).host
    const path = h.root + '/config/permissions.json'
    const fixture = JSON.parse(h.files[path])
    fixture.members[1].roleIds = []
    fixture.members[0].roleIds = ['guides']
    h.files[path] = JSON.stringify(fixture)
    h.change(h.root)
  })
  await expect(button(page,'Progress')).toHaveCount(0)
  await actor.selectOption('visitor')
  await expect(button(page,'Progress')).toHaveCount(0)
  await button(page,'Playtesting').click()
  await expect(button(page,'Apply to playtest')).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
})

test('permission refresh preserves eligible forms on the current profile and submits to the new session', async ({page}) => {
  await openManagement(page)
  await button(page,'Playtesting').click()
  const motivation = page.getByLabel('Motivation')
  await motivation.fill('Test flight controls')
  await page.getByLabel('Availability').fill('Saturday')
  await page.evaluate(() => {
    const h = (window as any).host
    const path = h.root + '/config/permissions.json'
    const fixture = JSON.parse(h.files[path])
    fixture.roles[0].permissions = []
    fixture.members.reverse()
    fixture.members.push({id:'newcomer',roleIds:[]})
    h.files[path] = JSON.stringify(fixture)
    h.change(h.root)
  })
  const actor = page.getByLabel('Act as',{exact:true})
  await expect(actor.locator('option[value=newcomer]')).toHaveCount(1)
  await expect(actor).toHaveValue('visitor')
  await expect(motivation).toHaveValue('Test flight controls')
  await expect(page.getByLabel('Availability')).toHaveValue('Saturday')
  await button(page,'Apply to playtest').click()
  await actor.selectOption('guide')
  await expect(page.getByText('Test flight controls',{exact:true})).toBeVisible()
})

test('permission refresh clears the repaired JSON error and leaves independent checks visible', async ({page}) => {
  await openManagement(page)
  await page.evaluate(() => {
    const h = (window as any).host
    const path = h.root + '/config/permissions.json'
    h.valid = h.files[path]
    h.files[path] = '{'
    h.change(h.root)
  })
  await button(page,'Onboarding').click()
  const invalidPermissions = page.getByRole('status').filter({hasText:'Invalid config/permissions.json'})
  await expect(invalidPermissions).toBeVisible()
  await button(page,'Bot Management').click()
  await expect(page.locator('.bot-management')).toContainText('config/permissions.json')
  await page.evaluate(() => {
    const h = (window as any).host
    h.files[h.root+'/config/permissions.json'] = h.valid
  })
  await page.locator('.bot-management').getByRole('button',{name:'Reload'}).click()
  await expect(page.getByRole('switch')).toHaveCount(7)
  await button(page,'Onboarding').click()
  await expect(invalidPermissions).toHaveCount(0)
  await expect(page.getByText(/Invalid JSON/)).toHaveCount(0)
  await expect(page.getByText(/The bot cannot post in #lobby/)).toBeVisible()
  await page.getByLabel(/Accept #rules/).check()
  await expect(page.getByText('Member · assigned')).toBeVisible()
})

test('Bot Management reload updates mounted Onboarding without replacing its draft', async ({page}) => {
  await openManagement(page)
  await button(page,'Onboarding').click()
  const template = page.getByLabel('Message template')
  await template.fill('My local edit')
  await template.press('/')
  await expect(template).toHaveValue('My local edit/')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByLabel(/Accept #rules/).check()
  await expect(page.getByText('Member · assigned')).toBeVisible()
  await button(page,'Bot Management').click()
  await changeBotAccess(page,false)
  await expect(page.locator('.bot-delivery')).toContainText('No server grant for ManageRoles')
  await button(page,'Open Onboarding for Verification').click()
  await expect(page.getByText('Role assignment blocked in this simulation.')).toBeVisible()
  await expect(page.getByText('Member · assigned')).toHaveCount(0)
  await expect(page.getByLabel(/Accept #rules/)).toHaveCount(0)
  await expect(template).toHaveValue('My local edit/')
  await button(page,'Bot Management').click()
  await changeBotAccess(page,true)
  await expect(page.getByText('No delivery warnings in the saved project.')).toBeVisible()
  await button(page,'Open Onboarding for Verification').click()
  await expect(page.getByLabel(/Accept #rules/)).not.toBeChecked()
  await page.getByLabel(/Accept #rules/).check()
  await expect(page.getByText('Member · assigned')).toBeVisible()
  await expect(template).toHaveValue('My local edit/')
})

test('Bot Management pauses an active exercise on permission changes and retains its history', async ({page}) => {
  await openManagement(page)
  await button(page,'Bot Management').click()
  await changeBotAccess(page,true)
  await expect(page.getByText('No delivery warnings in the saved project.')).toBeVisible()
  await button(page,'Onboarding').click()
  await page.getByLabel('Act as',{exact:true}).selectOption('guide')
  await button(page,'Advance').click()
  await expect(page.locator('.admin-tools').getByText('10 min',{exact:true})).toBeVisible()
  await button(page,'Bot Management').click()
  await changeBotAccess(page,false)
  await expect(page.locator('.bot-delivery')).toContainText('No server grant for ManageRoles')
  await button(page,'Onboarding').click()
  await expect(page.getByRole('alert')).toContainText('Project permissions changed')
  await expect(page.getByLabel(/Accept #rules/)).toHaveCount(0)
  await button(page,'Bot Management').click()
  await changeBotAccess(page,true)
  await expect(page.getByText('No delivery warnings in the saved project.')).toBeVisible()
  await button(page,'Onboarding').click()
  await expect(page.getByLabel(/Accept #rules/)).toBeVisible()
  await expect(page.locator('.admin-tools').getByText('10 min',{exact:true})).toBeVisible()
})

test('Bot Management shows the latest delivery checks during a module conflict', async ({page}) => {
  await openManagement(page)
  await button(page,'Bot Management').click()
  await changeBotAccess(page,true)
  await expect(page.getByText('No delivery warnings in the saved project.')).toBeVisible()
  const tickets = page.getByRole('switch',{name:'Tickets'})
  await tickets.press('Space')
  await changeBotAccess(page,false,true)
  await expect(page.getByRole('alert')).toContainText('The module file changed')
  await expect(tickets).toBeChecked()
  await expect(page.getByText('1 pending change')).toBeVisible()
  await expect(page.locator('.bot-delivery')).toContainText('No server grant for ManageRoles')
  await expect(page.getByText('No delivery warnings in the saved project.')).toHaveCount(0)
  await button(page,'Cancel changes').click()
  await expect(tickets).not.toBeChecked()
  await expect(page.getByRole('switch',{name:'Polls'})).not.toBeChecked()
  await expect(page.locator('.bot-delivery')).toContainText('No server grant for ManageRoles')
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
})

test('Bot Management protects required verification exports even with malformed optional messages', async ({page}) => {
  await openManagement(page)
  await button(page,'Bot Management').click()
  async function setRuleRequired(required:boolean) {
    await page.evaluate(required => {
      const h = (window as any).host
      const file = h.root + '/config/bot.json'
      const config = JSON.parse(h.files[file])
      config.modules.verification = required
      h.files[file] = JSON.stringify(config)
      h.files[h.root + '/config/messages.json'] = '{'
    },required)
    await page.locator('.bot-management').getByRole('button',{name:'Reload'}).click()
    await expect(page.locator('.bot-management [role=alert]')).toContainText('config/messages.json')
    await button(page,'Onboarding').first().click()
    await expect(page.getByText('Rule acceptance is paused.')).toBeVisible()
  }
  await setRuleRequired(true)
  const rule = page.getByLabel('Configure verification rule')
  await expect(rule).toBeChecked()
  await expect(rule).toBeDisabled()
  await button(page,'Bot Management').click()
  await setRuleRequired(false)
  await rule.uncheck()
  await expect(button(page,'Export community.json')).toBeEnabled()
  await button(page,'Bot Management').click()
  await setRuleRequired(true)
  await expect(page.getByText(/saved verification module requires a rule/)).toBeVisible()
  await expect(button(page,'Export community.json')).toBeDisabled()
  await expect(button(page,'Review settings')).toBeDisabled()
  await rule.check()
  await expect(rule).toBeDisabled()
  await expect(button(page,'Export community.json')).toBeEnabled()
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
})

test('Bot Management keeps narrow switches visible, opens search with slash and fits Reload', async ({page}) => {
  await openManagement(page)
  await page.addStyleTag({content:'body > main { height: 100dvh }'})
  await page.setViewportSize({width:375,height:675})
  await button(page,'Menu').click()
  await button(page,'Bot Management').click()
  const tickets = page.getByRole('switch',{name:'Tickets'})
  await tickets.focus()
  await expect(tickets).toBeInViewport({ratio:1})
  for (const enabled of [true,false]) {
    await tickets.press('Space')
    await expect(tickets).toBeChecked({checked:enabled})
    await expect(tickets).toBeFocused()
    await expect(tickets).toBeInViewport({ratio:1})
  }
  await tickets.press('/')
  await expect(page.getByLabel('Search tasks, channels and roles')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(tickets).toBeFocused()
  await page.setViewportSize({width:320,height:675})
  const reload = page.locator('.bot-heading button')
  await reload.scrollIntoViewIfNeeded()
  await expect(reload).toBeInViewport({ratio:1})
  expect(await reload.evaluate(el => {
    const text = document.createRange()
    text.selectNodeContents(el.lastChild!)
    return text.getClientRects().length
  })).toBe(1)
  expect(await page.locator('.bot-management .admin-body').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test('Bot Management stays out of navigation and search for a normal linked project', async ({page}) => {
  await openBot(page, true)
  await expect(workspace(page)).toHaveText('Linked')
  await expect(button(page,'Bot Management')).toHaveCount(0)
  await button(page,'Find a task').click()
  await page.getByLabel('Search tasks, channels and roles').fill('bot management')
  await expect(page.getByText(/No matches/)).toBeVisible()
  expect(await page.evaluate(() => (window as any).host.reads.some((path:string) => path.endsWith('/bot.json')))).toBe(false)
})

test('Bot Management opens from search, previews changes and uses saved switches in exercises', async ({page}) => {
  await page.setViewportSize({width:1440,height:950})
  await openManagement(page)
  await button(page,'Find a task').click()
  const search = page.getByLabel('Search tasks, channels and roles')
  await search.fill('bot management')
  await search.press('Enter')
  await expect(page.getByRole('switch')).toHaveCount(7)
  await expect(page.getByText('6 of 7 enabled')).toBeVisible()
  await expect(page.getByText(/Check ViewChannel and SendMessages/)).toBeVisible()
  const tickets = page.getByRole('switch',{name:'Tickets'})
  await expect(tickets).not.toBeChecked()
  await tickets.press('Space')
  await expect(page.getByText('1 pending change')).toBeVisible()
  await expect(page.getByText('7 of 7 enabled in draft')).toBeVisible()
  await button(page,'Open Tickets exercise').click()
  await expect(page.getByText(/Tickets module is disabled/)).toBeVisible()
  await expect(button(page,'Open ticket')).toHaveCount(0)
  await button(page,'Bot Management').click()
  await expect(tickets).toBeChecked()
  await page.evaluate(() => {
    const h = (window as any).host
    h.files[h.root+'/config/bot.json'] += ' '
  })
  await page.locator('.bot-management').getByRole('button',{name:'Reload'}).click()
  await expect(page.getByRole('alert')).toContainText('The module file changed')
  await expect(tickets).toBeChecked()
  await button(page,'Cancel changes').click()
  await expect(tickets).not.toBeChecked()
  await button(page,'Open Onboarding for Verification').click()
  await expect(page.getByLabel('Configure verification rule')).toBeDisabled()
  await page.getByLabel(/Accept #rules/).check()
  await expect(page.getByText('Member · assigned')).toBeVisible()
  await button(page,'Bot Management').click()
  await button(page,'Check permissions').click()
  await expect(page.getByRole('heading',{name:'Permissions',exact:true})).toBeVisible()
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
})

test('Bot Management validates a missing rule, fits a narrow tab and isolates project drafts', async ({page}) => {
  await openManagement(page,true)
  await page.setViewportSize({width:375,height:760})
  await button(page,'Menu').click()
  await button(page,'Bot Management').click()
  await page.getByRole('switch',{name:'Verification'}).press('Enter')
  await expect(page.getByRole('alert')).toContainText('Add a verification rule')
  expect(await page.locator('.bot-management .admin-body').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await button(page,'Open Onboarding for Welcome').click()
  await expect(page.getByText(/Verification is disabled/)).toBeVisible()
  await page.getByLabel('Configure verification rule').check()
  await button(page,'Review settings').click()
  await button(page,'Save reviewed settings').click()
  await expect(page.getByText('Saved and verified config/community.json.')).toBeVisible()
  await button(page,'Menu').click()
  await button(page,'Bot Management').click()
  await expect(page.getByText('1 pending change')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.getByTitle('Switch project').click()
  await button(page,'Duplicate current project').click()
  await expect(page.getByRole('switch',{name:'Verification'})).toHaveCount(0)
  await button(page,'Menu').click()
  await page.getByLabel('Search tasks, channels and roles').fill('bot management')
  await expect(page.getByText(/No matches/)).toBeVisible()
  await page.keyboard.press('Escape')
  await page.setViewportSize({width:1350,height:850})
  await page.getByTitle('Switch project').click()
  await page.getByRole('dialog').getByRole('button',{name:/Orbit Workshop/}).first().click()
  await button(page,'Bot Management').click()
  await expect(page.getByRole('switch',{name:'Verification'})).not.toBeChecked()
  await expect(page.getByText('Saved settings',{exact:true})).toBeVisible()
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual(['/projects/Orbit/config/community.json'])
})

test('Bot Management fails closed and recovers after external changes without losing records', async ({page}) => {
  await openManagement(page)
  await button(page,'Bot Management').click()
  async function replace(value:string) {
    await page.evaluate(value => {
      const h = (window as any).host
      const path = h.root + '/config/bot.json'
      h.original ??= JSON.parse(h.files[path])
      if (value==='missing') delete h.files[path]
      else if (value==='invalid') h.files[path] = '{'
      else h.files[path] = JSON.stringify({version:1,modules:{...h.original.modules,tickets:value==='enabled',welcome:false}})
      h.change(h.root)
    },value)
  }
  await replace('missing')
  await expect(page.getByRole('alert')).toContainText('Add a version 1 config/bot.json')
  await replace('invalid')
  await expect(page.getByRole('alert')).toContainText('Check config/bot.json')
  await button(page,'Events').click()
  await expect(page.getByText(/Check config\/bot.json/)).toBeVisible()
  await replace('enabled')
  await button(page,'Onboarding').click()
  await expect(page.getByText(/Welcome is disabled/)).toBeVisible()
  await button(page,'Tickets').click()
  await page.getByLabel('Subject').fill('Lost key')
  await page.getByLabel('Request',{exact:true}).fill('Help please')
  await button(page,'Open ticket').click()
  await replace('disabled')
  await expect(page.getByText(/Tickets module is disabled/)).toBeVisible()
  await expect(page.getByText('Help please')).toBeVisible()
  await expect(button(page,'Open ticket')).toHaveCount(0)
  await replace('enabled')
  await expect(button(page,'Open ticket')).toBeVisible()
  await expect(page.getByText('Help please')).toBeVisible()
})

test('link survives reopening, reloads clean drafts and saves reviewed legacy JSON', async ({ page }) => {
  await expect(page.getByText('../secret.json')).toHaveCount(0)
  await button(page, 'invalid.json').click()
  await expect(page.getByRole('alert')).toContainText('Unsupported')
  await pick(page)
  await page.evaluate(() => (window as any).host.mount())
  await expect(workspace(page)).toHaveText('Linked')
  await changeDisk(page, 'remote-event')
  await page.locator('.rowname').filter({ hasText: 'remote-event' }).click()
  await expect(page.getByLabel('Channel name')).toHaveValue('remote-event')
  await page.getByLabel('Channel name').fill('local-event')
  await page.getByLabel('Channel name').blur()
  await expect(workspace(page)).toHaveText('Review changes')
  await workspace(page).click()
  await expect(page.getByLabel('Current file')).toHaveValue(/remote-event/)
  await expect(page.getByLabel('Local draft')).toHaveValue(/local-event/)
  await button(page, 'Save reviewed changes').click()
  await expect(page.getByText(/Saved to workspace/)).toBeVisible()
  await expect(workspace(page)).toHaveText('Linked')
  const result = await page.evaluate(() => {
    const h = (window as any).host
    return [h.writes, h.git, JSON.parse(h.files[h.writes[0]])]
  })
  expect(result).toEqual([
    ['/active/data/community.json'],
    '/active',
    { roles: ['Coach'], categories: [{ name: 'Club', access: 'private', roles: ['Coach'], text: ['local-event'] }] },
  ])
})
test('changed after review blocks writing and supports undoable conflict recovery', async ({ page }) => {
  await pick(page)
  await page.getByLabel('Channel name').fill('draft')
  await page.getByLabel('Channel name').blur()
  await workspace(page).click()
  await expect(button(page, 'Save reviewed changes')).toBeEnabled()
  await changeDisk(page, 'new-external', false)
  await button(page, 'Save reviewed changes').click()
  await expect(page.getByRole('alert')).toContainText('changed after review')
  await button(page, 'Refresh').click()
  await expect(page.getByText(/Both the file/)).toBeVisible()
  await expect(button(page, 'Save reviewed changes')).toHaveCount(0)
  await button(page, 'Use file version').click()
  await button(page, 'Replace local draft').click()
  await expect(page.locator('.rowname').filter({ hasText: 'new-external' })).toBeVisible()
  await page.getByTitle('Undo').click()
  await expect(page.locator('.rowname').filter({ hasText: 'draft' })).toBeVisible()
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
})
test('new file is linked, invalid external changes cannot replace it and unlink keeps both versions', async ({
  page,
}) => {
  await button(page, 'Create linked file').click()
  await button(page, 'Create and link').click()
  await expect(page.getByText('Draft matches the file.')).toBeVisible()
  await button(page, 'Open in Mango').click()
  expect(
    await page.evaluate(() => {
      const h = (window as any).host
      return h.opened === h.writes[0]
    }),
  ).toBeTruthy()
  await page.evaluate(() => {
    const h = (window as any).host
    h.files[h.opened] = '{'
    h.change('/active')
  })
  await expect(workspace(page)).toHaveText('Check file')
  await expect(page.getByLabel('Channel name')).toHaveValue('general')
  await workspace(page).click()
  await button(page, 'Unlink file').click()
  await button(page, 'Unlink and keep draft').click()
  await expect(workspace(page)).toHaveText('Workspace')
  expect(
    await page.evaluate(() => {
      const h = (window as any).host
      return h.files[h.opened]
    }),
  ).toBe('{')
})
test('local edits survive Mango file events, blocked conversion, and another workspace', async ({ page }) => {
  await pick(page)
  await page.getByLabel('Topic').fill('Cannot store this in legacy JSON')
  await page.getByLabel('Topic').blur()
  await workspace(page).click()
  await expect(page.getByRole('alert')).toContainText('custom channel settings')
  await expect(button(page, 'Save reviewed changes')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await changeDisk(page, 'changes')
  await expect(workspace(page)).toHaveText('Conflict')
  await expect(page.getByLabel('Topic')).toHaveValue('Cannot store this in legacy JSON')
  await page.evaluate(() => {
    const h = (window as any).host
    h.root = '/other'
    h.mount()
  })
  await expect(workspace(page)).toHaveText('Other workspace')
  await workspace(page).click()
  await expect(button(page, 'Save reviewed changes')).toHaveCount(0)
  await expect(button(page, 'Open in Mango')).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
})

async function openBot(page: Page, enabled: boolean, valid = true) {
  await page.evaluate(({ enabled, valid }) => {
    const host = (window as any).host
    host.root = 'env://host/box/home/agent/work/Example Bot'
    host.files[host.root + '/discord-designer.json'] = JSON.stringify({ autoLink: enabled })
    host.files[host.root + '/config/server.json'] = valid ? JSON.stringify({
      version: 1, server: { name: 'Example Guild', description: '' }, roles: [],
      categories: [{ id: 'public', name: 'Public', access: 'standard', roles: [],
        channels: [{ id: 'news', name: 'bulletins', type: 'text' }] }],
    }) : '{'
    host.mount()
  }, { enabled, valid })
}

test('an opted-in environment opens the V1 file, preserves an edited draft and honors unlink', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 760 })
  await expect(workspace(page).locator('span')).toBeVisible()
  await openBot(page, true)
  await expect(workspace(page)).toHaveText('Linked')
  await expect(page.getByTitle('Switch project')).toContainText('Example Guild')
  await page.getByLabel('Channel name').fill('updates')
  await page.getByLabel('Channel name').press('Enter')
  await expect(workspace(page)).toHaveText('Review changes')
  await page.evaluate(() => (window as any).host.mount())
  await expect(workspace(page)).toHaveText('Review changes')
  await expect(page.getByLabel('Channel name')).toHaveValue('updates')
  await workspace(page).click()
  await button(page, 'Save reviewed changes').click()
  await expect(workspace(page)).toHaveText('Linked')
  await button(page, 'Unlink file').click()
  await button(page, 'Unlink and keep draft').click()
  await expect(workspace(page)).toHaveText('Workspace')
  await page.evaluate(() => (window as any).host.mount())
  await expect(workspace(page)).toHaveText('Workspace')
  expect(await page.evaluate(() => {
    const h = (window as any).host
    return [Object.keys(h.docs).length, h.writes, JSON.parse(h.files[h.writes[0]]).categories[0].channels[0]]
  })).toEqual([2, ['env://host/box/home/agent/work/Example Bot/config/server.json'],
    { id: 'news', name: 'updates', type: 'text' }])
})

test('disabled auto-link skips the configuration and malformed V1 never replaces a draft', async ({ page }) => {
  await openBot(page, false)
  await expect(workspace(page)).toHaveText('Workspace')
  expect(await page.evaluate(() => (window as any).host.reads)).toEqual([
    'env://host/box/home/agent/work/Example Bot/discord-designer.json',
  ])
  await openBot(page, true, false)
  await expect(page.getByRole('alert')).toContainText('config/server.json')
  await expect(page.getByTitle('Switch project')).toContainText('Orbit Community')
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
  await openBot(page, true)
  await expect(workspace(page)).toHaveText('Linked')
})

async function openAdministration(page: Page) {
  await openBot(page, true)
  await expect(workspace(page)).toHaveText('Linked')
  await page.evaluate(() => {
    const h = (window as any).host
    const put = (name:string, value:unknown) => h.files[h.root+'/'+name+'.json'] = JSON.stringify(value)
    put('discord-designer', { autoLink:true, administration:{staffRoleIds:[]} })
    put('config/community',{ version:1,welcome:{channelId:'news',template:'Hello {member}'} })
    put('config/permissions',{ version:1,everyone:['ViewChannel','SendMessages'], roles:[{id:'@bot',permissions:[]}],
      members:[{id:'reader',roleIds:[]}],overwrites:[] })
    put('config/threads',{ version:1, threads:[] })
  })
  await button(page,'Administration').click()
  await expect(page.getByLabel('Act as')).toHaveValue('reader')
  await button(page,'Onboarding').click()
}
test('administration preserves settings while switching views and saves only reviewed community JSON', async ({page})=>{
  await openAdministration(page)
  const template = page.getByLabel('Message template')
  await template.fill('Hello {member} in {channel:missing}')
  await expect(button(page,'Review settings')).toBeDisabled()
  await template.fill('Hello {member} in {channel:news}')
  await button(page,'Server design').click()
  await button(page,'Onboarding').click()
  await expect(page.locator('.admin-message')).toHaveText('Hello reader in #bulletins')
  await button(page,'Review settings').click()
  expect(await page.evaluate(()=>(window as any).host.writes)).toEqual([])
  await button(page,'Save reviewed settings').click()
  await expect(page.getByText('Saved and verified config/community.json.')).toBeVisible()
  expect(await page.evaluate(()=>{
    const h = (window as any).host
    return [h.writes,JSON.parse(h.files[h.writes[0]]).welcome.template]
  })).toEqual([['env://host/box/home/agent/work/Example Bot/config/community.json'],'Hello {member} in {channel:news}'])
})
test('community conflict keeps the local template intact', async ({page})=>{
  await openAdministration(page)
  await page.getByLabel('Message template').fill('My draft')
  await button(page,'Review settings').click()
  await page.evaluate(()=>{
    const h = (window as any).host
    h.files[h.root+'/config/community.json'] += ' '
  })
  await button(page,'Save reviewed settings').click()
  await expect(page.getByRole('alert')).toContainText('Community file changed')
  await expect(page.getByLabel('Message template')).toHaveValue('My draft')
  expect(await page.evaluate(()=>(window as any).host.writes)).toEqual([])
})
test('tickets and moderation share the simulated clock', async ({ page })=>{
  const click = (name:string) => button(page,name).click()
  const actor = page.getByLabel('Act as',{exact:true})
  await page.keyboard.press('Escape')
  await click('Administration')
  await click('Tickets')
  await page.getByLabel('Subject').fill('Lost key')
  await page.getByLabel('Request',{exact:true}).fill('Help please')
  await click('Open ticket')
  await expect(page.getByText('Help please')).toBeVisible()
  await actor.selectOption('member')
  await expect(page.getByText('Help please')).toHaveCount(0)
  await expect(button(page,'Export transcript')).toHaveCount(0)
  await actor.selectOption('staff')
  await click('Claim ticket')
  await page.getByLabel('Reply or closing reason').fill('All done')
  await click('Close ticket')
  await expect(page.getByText('All done')).toBeVisible()
  const download = page.waitForEvent('download')
  await click('Export transcript')
  const transcript = await download
  expect(transcript.suggestedFilename()).toBe('ticket-1.json')
  const record = JSON.parse(await readFile(await transcript.path(),'utf8'))
  expect(record.offline).toBe(true)
  expect(record.ticket.history.map(entry=>entry.type)).toEqual(['open','claim','close'])
  await click('Moderation')
  await page.getByRole('combobox',{name:'Member', exact:true}).selectOption('visitor')
  await page.getByLabel('Case reason').fill('Pause')
  await click('Start timeout')
  await actor.selectOption('visitor')
  await click('Tickets')
  await expect(button(page,'Open ticket')).toHaveCount(0)
  await expect(page.getByText('All done')).toBeVisible()
  await actor.selectOption('staff')
  await click('Advance')
  await actor.selectOption('visitor')
  await expect(button(page,'Open ticket')).toBeVisible()
  await click('Reload')
  await click('Discard and reload')
  await expect(page.getByText('All done')).toHaveCount(0)
  expect(await page.evaluate(()=>(window as any).host.writes)).toEqual([])
})
test('activities, voting and playtest decisions work in narrow tabs', async ({page})=>{
  await page.setViewportSize({width:390,height:780})
  const click = async (name:string) => {
    if (['Administration','Events','Polls','Playtesting','Permissions'].includes(name)) await button(page,'Menu').click()
    await button(page,name).click()
  }
  const actor = page.getByLabel('Act as',{exact:true})
  await page.keyboard.press('Escape')
  await click('Administration')
  await actor.selectOption('staff')
  await click('Events')
  await page.getByLabel('Event title').fill('First run')
  await click('Schedule event')
  await actor.selectOption('visitor')
  await click('Register')
  await expect(page.getByText(/1\/8 going/)).toBeVisible()
  await click('Polls')
  await actor.selectOption('staff')
  await page.getByLabel('Question').fill('When?')
  await page.getByLabel('Options (one per line)').fill('Today\nTomorrow')
  await click('Create poll')
  await actor.selectOption('member')
  await click('Today · 0')
  await expect(button(page,'Today · 1')).toBeVisible()
  await click('Playtesting')
  await page.getByLabel('Availability').fill('Evenings')
  await page.getByLabel('Motivation').fill('Testing')
  await click('Apply to playtest')
  await actor.selectOption('staff')
  await page.getByLabel('Decision reason').fill('Good match')
  await click('Approve')
  await expect(page.getByText('member · Approved')).toBeVisible()
  await click('Permissions')
  await page.getByLabel('View as bot').check()
  await expect(page.getByRole('heading',{name:'View as bot'})).toBeVisible()
  expect(await page.locator('.admin-body').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
})

test('community saves require matching server content and the project opt-in', async ({page})=>{
  await openAdministration(page)
  await page.getByLabel('Message template').fill('Revised')
  await button(page,'Review settings').click()
  await page.evaluate(()=>{
    const h=(window as any).host
    const path=h.root+'/config/server.json'
    h.before=h.files[path]
    h.files[path]=h.before.replace('bulletins','announcements')
  })
  await button(page,'Save reviewed settings').click()
  await expect(page.getByRole('alert')).toContainText('sync the server design')
  await page.evaluate(()=>{
    const h=(window as any).host
    h.files[h.root+'/config/server.json']=h.before
    h.files[h.root+'/discord-designer.json']='{}'
  })
  await button(page,'Review settings').click()
  await button(page,'Save reviewed settings').click()
  await expect(page.getByRole('alert')).toContainText('Enable administration')
  expect(await page.evaluate(()=>(window as any).host.writes)).toEqual([])
})
test('unreadable simulation data pauses exercises without hiding valid community settings',async ({page})=>{
  await openAdministration(page)
  await page.evaluate(()=>{
    const h=(window as any).host
    h.files[h.root+'/config/permissions.json']='{}'
  })
  await button(page,'Reload').click()
  await button(page,'Discard and reload').click()
  await expect(page.getByLabel('Message template')).toHaveValue('Hello {member}')
  await button(page,'Tickets').click()
  await expect(page.getByText('Simulation paused')).toBeVisible()
  await expect(button(page,'Open ticket')).toHaveCount(0)
})

test('matrix explains timeouts across profiles and updates after the clock advances', async ({page}) => {
  await page.keyboard.press('Escape')
  const click = (name:string) => button(page,name).click()
  await click('Administration')
  await page.getByLabel('Act as').selectOption('staff')
  await click('Moderation')
  await page.getByRole('combobox',{name:'Member', exact:true}).selectOption('visitor')
  await page.getByLabel('Case reason').fill('Timeout exercise')
  await click('Start timeout')
  await click('Permissions')
  await click('Compare profiles')
  await page.getByRole('combobox', {name:'Permission',exact:true}).selectOption('SendMessages')
  await page.getByLabel('Differences only').check()
  const table = page.getByRole('table', {name:'Send messages'})
  await expect(table.getByRole('columnheader')).toHaveCount(5)
  await table.getByRole('button',{name:/visitor .*general · Deny/}).first().click()
  await expect(page.getByText(/Deny · Member timeout/)).toBeVisible()
  await page.setViewportSize({width:390,height:750})
  expect(await page.locator('.admin-body').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
  await click('Advance')
  await expect(table.getByRole('button',{name:/visitor .*general · Deny/})).toHaveCount(0)
  await page.getByLabel('Differences only').uncheck()
  await expect(table.getByRole('button',{name:/visitor .*general · Allow/}).first()).toBeVisible()
  expect(await page.evaluate(()=>(window as any).host.writes)).toEqual([])
})

async function prepareVerification(page: Page, withThreads: boolean) {
  await openBot(page, true)
  await expect(workspace(page)).toHaveText('Linked')
  await page.evaluate(includeThreads => {
    const h = (window as any).host
    const put = (name:string,value:unknown) => h.files[h.root+'/'+name+'.json'] = JSON.stringify(value)
    const layout = JSON.parse(h.files[h.root+'/config/server.json'])
    layout.roles = [{id:'helpers',name:'Helpers'}, {id:'player',name:'Player'}]
    layout.categories.push({id:'private', name:'Office', access:'private', roles:[],
      channels:[{id:'logs',name:'logs',type:'text'}]})
    put('config/server', layout)
    put('discord-designer', { autoLink:true, administration:{staffRoleIds:['helpers']} })
    put('config/community',{ version:1,welcome:{channelId:'news',template:'Hello {member}'} })
    put('config/permissions',{ version:1,everyone:['ViewChannel','SendMessages','ReadMessageHistory'],
      roles:[{id:'@bot',permissions:['ManageRoles']},{id:'helpers',permissions:[]},{id:'player',permissions:[]}],
      members:[{id:'reader',roleIds:[]}],overwrites:[] })
    if (includeThreads) put('config/threads',{ version:1, threads:[] })
    h.change(h.root)
  }, withThreads)
  await expect(page.getByText('Office',{exact:true}).first()).toBeVisible()
  await button(page,'Administration').click()
  await button(page,'Onboarding').click()
  await page.getByLabel('Enable verification').check()
  await expect(page.getByLabel('Member role')).toHaveValue('player')
  await expect(page.getByLabel('Member role').locator('[value=helpers]')).toBeDisabled()
  await page.getByLabel(/Accept #bulletins/).check()
  await expect(page.getByText('Player · assigned')).toBeVisible()
}

test('verification loads and saves without a thread file and rejects malformed scenarios on reload', async ({ page }) => {
  await prepareVerification(page, false)
  await button(page, 'Review settings').click()
  await button(page, 'Save reviewed settings').click()
  await expect(page.getByText('Saved and verified config/community.json.')).toBeVisible()
  expect(await page.evaluate(() => {
    const h = (window as any).host
    return [h.writes.map(path => path.slice(h.root.length)), JSON.parse(h.files[h.writes[0]]).verification,
      h.reads.some(path => path.endsWith('/threads.json'))]
  })).toEqual([['/config/community.json'], { rulesChannelId: 'news', roleId: 'player' }, false])
  await page.evaluate(() => {
    const h = (window as any).host
    h.files[h.root + '/config/threads.json'] = '{'
  })
  await button(page, 'Reload').click()
  await button(page, 'Discard and reload').click()
  await button(page, 'Tickets').click()
  await expect(page.getByText('Simulation paused')).toBeVisible()
})

test('verification checks role overrides again at save and preserves the draft', async ({page}) => {
  await prepareVerification(page, true)
  await button(page,'Review settings').click()
  await page.evaluate(() => {
    const h = (window as any).host
    const path = h.root + '/config/permissions.json'
    const fixture = JSON.parse(h.files[path])
    fixture.overwrites.push({channelId:'logs',roleId:'player',allow:['ViewChannel'],deny:[]})
    h.files[path] = JSON.stringify(fixture)
  })
  await button(page,'Save reviewed settings').click()
  await expect(page.getByRole('alert')).toContainText('Verification would grant restricted access')
  await expect(page.getByLabel('Member role')).toHaveValue('player')
  expect(await page.evaluate(()=>(window as any).host.writes)).toEqual([])
})

test('onboarding inserts placeholders at the cursor and provides a plain language review', async ({page}) => {
  await openAdministration(page)
  const template = page.getByLabel('Message template')
  await template.fill('Hi! Welcome to')
  await template.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(2,2))
  await button(page,'Member name').click()
  await template.press('End')
  await button(page,'Server name').click()
  await page.getByLabel('Channel reference').selectOption('news')
  await button(page,'Insert').click()
  await expect(template).toHaveValue('Hi {member}! Welcome to {server} {channel:news}')
  await expect(page.locator('.admin-message')).toHaveText('Hi reader! Welcome to Example Guild #bulletins')
  await button(page,'Administration').click()
  await button(page,'Unsaved onboarding draft').click()
  await button(page,'Review settings').click()
  await expect(page.getByText('Replace the welcome message.')).toBeVisible()
  expect(await page.evaluate(()=>(window as any).host.writes)).toEqual([])
})

test('workspace stays labelled on a narrow tab and search can open it', async ({page}) => {
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width:360, height:760 })
  await expect(workspace(page).locator('span')).toBeVisible()
  await button(page,'Menu').click()
  const input = page.getByLabel('Search tasks, channels and roles')
  await input.fill('verknüpfen')
  await input.press('Enter')
  await expect(page.getByRole('dialog',{name:'Workspace file'})).toBeVisible()
  expect(await page.evaluate(()=>(window as any).host.writes)).toEqual([])
})

test('staff save and restore offline progress across tab restarts without writing project files', async ({page})=>{
  const click = (name:string) => button(page,name).click()
  const actor = page.getByLabel('Act as',{exact:true})
  await page.keyboard.press('Escape')
  await click('Tickets')
  await expect(button(page,'Progress')).toHaveCount(0)
  await page.getByLabel('Subject').fill('Missing map')
  await page.getByLabel('Request',{exact:true}).fill('Lost after checkpoint')
  await click('Open ticket')
  await actor.selectOption('staff')
  await click('Claim ticket')
  await click('Advance')
  await click('Progress')
  await click('Save locally')
  await expect(page.getByText('Progress saved in Mango.')).toBeVisible()
  expect(await page.evaluate(()=>JSON.stringify((window as any).host.docs))).not.toContain('Missing map')
  await page.evaluate(()=>(window as any).host.mount())
  await click('Tickets')
  await actor.selectOption('staff')
  await expect(page.getByText('Lost after checkpoint')).toHaveCount(0)
  await click('Progress')
  await click('Resume saved')
  await expect(page.getByText(/3 saved actions/)).toBeVisible()
  await click('Restore simulation')
  await expect(page.getByText('Lost after checkpoint')).toBeVisible()
  await expect(button(page,'Release ticket')).toBeVisible()
  await expect(page.locator('.admin-tools')).toContainText('10 min')
  await actor.selectOption('member')
  await expect(page.getByText('Lost after checkpoint')).toHaveCount(0)
  await actor.selectOption('staff')
  await click('Progress')
  await click('Remove local save')
  await click('Confirm remove')
  await expect(button(page,'Resume saved')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByText('Lost after checkpoint')).toBeVisible()
  expect(await page.evaluate(()=>(window as any).host.writes)).toEqual([])
})

test('simulation files are validated before confirmation and stale local saves fail safely', async ({page})=>{
  const click = (name:string) => button(page,name).click()
  await page.keyboard.press('Escape')
  await click('Administration')
  await page.getByLabel('Act as',{exact:true}).selectOption('staff')
  await click('Advance')
  await click('Progress')
  await click('Save locally')
  await expect(page.getByText('Progress saved in Mango.')).toBeVisible()
  const pending = page.waitForEvent('download')
  await click('Export simulation')
  const download = await pending
  const path = await download.path()
  const data = JSON.parse(await readFile(path,'utf8'))
  expect(data.actions).toEqual([['clock.advance','staff',10]])
  await page.evaluate(()=>{ const h=(window as any).host; h.backups[Object.keys(h.backups)[0]].rev++ })
  await click('Save locally')
  await click('Confirm replace')
  await expect(page.getByRole('alert')).toContainText('another window')
  const file = page.locator('.progress-panel input[type=file]')
  await file.setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{}')})
  await expect(page.getByRole('alert')).toContainText('Invalid offline')
  await expect(button(page,'Restore simulation')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await click('Advance')
  await click('Progress')
  await file.setInputFiles(path)
  await click('Cancel')
  await page.keyboard.press('Escape')
  await expect(page.locator('.admin-tools')).toContainText('20 min')
  await click('Progress')
  await page.setViewportSize({width:360,height:700})
  await file.setInputFiles(path)
  await click('Restore simulation')
  await expect(page.locator('.admin-tools')).toContainText('10 min')
  expect(await page.evaluate(()=>(window as any).host.writes)).toEqual([])
})

function clubCapture() {
  return { version:1, kind:'discord-observation', guildId:'123456789012345678', name:'Club preview',
    capturedAt:'2026-01-01T10:20:30.000Z', approximateMembers:42, state:{
      guild:'offline-guild',bot:'offline-bot',
      roles:[{id:'123456789012345670',name:'Coach',managed:false}],
      channels:[
        {id:'123456789012345671',name:'Club',type:4,permission_overwrites:[]},
        {id:'123456789012345672',name:'training',type:0,parent_id:'123456789012345671',permission_overwrites:[]},
      ],
    }}
}
const comparisonFile = (data:unknown) => ({name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))})

test('compare a capture with reviewed identities, keep links on rename and reject another guild', async ({page})=>{
  await pick(page)
  const click = (name:string) => button(page,name).click()
  await click('Compare server')
  const capture = clubCapture()
  const file = comparisonFile
  const picker = page.getByLabel('Discord capture',{exact:true})
  await picker.setInputFiles(file(capture))
  await expect(page.getByText('0 of 3 draft items linked')).toBeVisible()
  await expect(button(page,'Link training')).toHaveCount(0)
  for(const name of ['Coach','Club','training']) await click('Link '+name)
  const download = page.waitForEvent('download')
  await click('Export links')
  const links = JSON.parse(await readFile(await (await download).path(),'utf8'))
  expect(links.links).toHaveLength(3)
  await click('Show comparison')
  await expect(page.locator('.comparison')).toContainText('permissions')
  await click('Server design')
  await page.getByLabel('Channel name').fill('practice')
  await page.getByLabel('Channel name').blur()
  await click('Compare server')
  await expect(page.locator('.comparison')).toContainText('rename')
  await picker.setInputFiles(file(capture))
  const mapping = page.getByLabel('Server links',{exact:true})
  await mapping.setInputFiles(file({...links,guildId:'123456789012345679'}))
  await expect(page.getByRole('alert')).toContainText('this Discord server')
  await expect(page.getByText('3 of 3 draft items linked')).toBeVisible()
  await click('Clear')
  await picker.setInputFiles(file(capture))
  await expect(page.getByText('0 of 3 draft items linked')).toBeVisible()
  await mapping.setInputFiles(file(links))
  await click('Show comparison')
  await expect(page.locator('.comparison')).toContainText('rename')
  await page.locator('.comparison summary').filter({hasText:'rename'}).click()
  await click('Open in editor')
  await expect(page.getByLabel('Channel name')).toHaveValue('practice')
  await click('Compare server')
  await picker.setInputFiles(file({}))
  await expect(page.getByRole('alert')).toContainText('Previous comparison retained')
  await expect(page.locator('.comparison')).toContainText('Club preview')
  expect(await page.evaluate(()=>(window as any).host.writes)).toEqual([])
})

test('comparison example stays offline and fits narrow tabs', async ({page})=>{
  await page.keyboard.press('Escape')
  await button(page,'Compare server').click()
  await button(page,'Try an example').click()
  await expect(page.locator('.comparison')).toContainText('Example only')
  await expect(page.locator('.comparison')).toContainText('rename')
  await page.setViewportSize({width:360,height:720})
  await page.getByLabel('Search differences').fill('old-lobby')
  await expect(page.locator('.comparison').getByRole('status')).toHaveText('1 of 1 shown')
  await page.locator('.comparison summary').first().click()
  await expect(page.locator('.comparison')).toContainText('old-lobby')
  await button(page,'Review links').click()
  await expect(button(page,'Export links')).toHaveCount(0)
  expect(await page.locator('.comparison .admin-body').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(3)
  expect(await page.evaluate(()=>(window as any).host.writes)).toEqual([])
})

test('linked environments browse captures on demand and never change the workspace', async ({page})=>{
  await openBot(page,true)
  await expect(workspace(page)).toHaveText('Linked')
  await page.evaluate(()=>{
    const h=(window as any).host
    h.files[h.root+'/observations/before.observation.json']=JSON.stringify({
      version:1,kind:'discord-observation',guildId:'123456789012345678',name:'Sample guild',
      capturedAt:'2026-01-01T10:20:30.000Z',approximateMembers:null,
      state:{guild:'offline-guild',bot:'offline-bot',roles:[],channels:[]},
    })
  })
  await button(page,'Compare server').click()
  await button(page,'Project captures').click()
  await expect(page.locator('.comparison')).not.toContainText('secret')
  await expect(page.locator('.comparison')).not.toContainText('folder.observation')
  expect(await page.evaluate(()=>(window as any).host.reads.join(' '))).not.toContain('observations/')
  await button(page,'before.observation.json').click()
  await expect(page.locator('.comparison h1')).toHaveText('Sample guild')
  await button(page,'Show comparison').click()
  await expect(page.locator('.comparison')).toContainText('Differences · 2')
  expect(await page.evaluate(()=>(window as any).host.writes)).toEqual([])
})

test('permission targets and outdated links stay distinct across captures in narrow tabs', async ({page})=>{
  await pick(page)
  const click = (name:string) => button(page,name).click()
  const file = comparisonFile
  const picker = page.getByLabel('Discord capture',{exact:true})
  const first = '123456789012345670', second = '123456789012345671', replacement = '123456789012345672'
  const club = '123456789012345673', training = '123456789012345674'
  const capture = (ids:string[]) => ({
    version:1, kind:'discord-observation', guildId:'123456789012345678', name:'Club preview',
    capturedAt:'2026-01-01T10:20:30.000Z', approximateMembers:42, state:{
      guild:'offline-guild',bot:'offline-bot',
      roles:ids.map(id=>({id,name:'Coach',managed:false})),
      channels:[
        {id:club,name:'Club',type:4,permission_overwrites:ids.map(id=>({id,type:0,allow:'1024',deny:'0'}))},
        {id:training,name:'training',type:0,parent_id:club,permission_overwrites:[]},
      ],
    },
  })
  const exportLinks = async () => {
    const download = page.waitForEvent('download')
    await click('Export links')
    return JSON.parse(await readFile(await (await download).path(),'utf8'))
  }
  const checkWidth = async () => {
    expect(await page.locator('.comparison .admin-body').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(3)
  }
  await click('Compare server')
  await picker.setInputFiles(file(capture([first,second])))
  await expect(button(page,'Link Coach')).toHaveCount(0)
  await page.locator('.match').filter({hasText:'Coach'}).getByText('Choose').click()
  await page.getByLabel('Match Coach').selectOption(second)
  await page.getByRole('button',{name:/^Confirm match for Coach/}).click()
  await click('Link Club')
  await click('Link training')
  const original = await exportLinks()
  const pair = (id:string) => original.links.find((link:{discordId:string})=>link.discordId===id)
  await click('Show comparison')
  await page.setViewportSize({width:360,height:800})
  const difference = page.locator('.comparison details').filter({hasText:'permissions'}).first()
  await difference.locator('summary').click()
  const [captured,draft] = await difference.locator('pre').all()
  await expect(captured).toContainText('Coach · '+first)
  await expect(captured).toContainText('Coach · '+second)
  await expect(draft).toContainText('Coach · '+second)
  await expect(draft).not.toContainText(first)
  await expect(draft).toContainText('@everyone')
  await expect(draft).toContainText('Bot')
  await checkWidth()

  await page.setViewportSize({width:1280,height:800})
  await click('Server design')
  await click('training')
  await click('Delete')
  await click('Delete from project')
  await click('Compare server')
  await expect(page.getByRole('alert')).toContainText('Review links')
  await click('Review links')
  await expect(page.getByText('Missing from draft')).toBeVisible()
  await picker.setInputFiles(file(capture([replacement])))
  await page.setViewportSize({width:360,height:800})
  const outdated = page.locator('.outdated-link')
  await expect(outdated).toHaveCount(2)
  await expect(button(page,'Show comparison')).toBeDisabled()
  await checkWidth()
  for (const [id,reason] of [[training,'Missing from draft'],[second,'Missing from capture']]) {
    const row = outdated.filter({hasText:reason})
    await expect(row).toContainText(pair(id).resourceId)
    await expect(row).toContainText(id)
    await expect(button(page,'Export links')).toBeDisabled()
    await row.getByRole('button',{name:/Unlink/}).click()
  }
  await expect(outdated).toHaveCount(0)
  await expect(button(page,'Link Coach')).toBeVisible()
  await expect(page.getByText('1 of 2 draft items linked')).toBeVisible()
  expect((await exportLinks()).links).toEqual([pair(club)])
  await page.getByLabel('Server links',{exact:true}).setInputFiles(file(original))
  await expect(page.getByRole('alert')).toContainText('Previous comparison retained')
  await click('Show comparison')
  await expect(page.locator('.comparison')).toContainText('Differences')
  await expect(page.locator('.comparison')).toContainText('training')
  await page.setViewportSize({width:1280,height:800})
  await page.getByTitle('Switch project').click()
  await page.getByRole('dialog').getByText('Orbit Community').click()
  await click('Compare server')
  await expect(button(page,'Try an example')).toBeVisible()
  await expect(page.locator('.comparison')).not.toContainText('Club preview')
  expect(await page.evaluate(()=>(window as any).host.writes)).toEqual([])
})

for (const scenario of [
  {kind:'deleted', reason:'Missing from both draft and capture'},
  {kind:'managed', reason:'Managed by an integration'},
  {kind:'changed', reason:'Item types no longer match'},
]) {
  test('review and unlink one outdated link: '+scenario.reason, async ({page})=>{
    await pick(page)
    const click = (name:string) => button(page,name).click()
    const picker = page.getByLabel('Discord capture',{exact:true})
    const capture = clubCapture()
    const exportLinks = async () => {
      const download = page.waitForEvent('download')
      await click('Export links')
      return JSON.parse(await readFile(await (await download).path(),'utf8')).links
    }
    await click('Compare server')
    await picker.setInputFiles(comparisonFile(capture))
    for (const name of ['Coach','Club','training']) await click('Link '+name)
    const original = await exportLinks()
    const {roles,channels} = capture.state
    const affected = scenario.kind === 'managed' ? roles[0].id : channels[1].id
    if (scenario.kind === 'deleted') {
      await click('Server design')
      await click('training')
      await click('Delete')
      await click('Delete from project')
      await click('Compare server')
      channels.pop()
    } else if (scenario.kind === 'managed') {
      roles[0].managed = true
    } else {
      channels[1].type = 2 // Voice channel instead of text
    }
    await picker.setInputFiles(comparisonFile(capture))
    const row = page.locator('.outdated-link')
    await expect(row).toHaveCount(1)
    await expect(row).toContainText(scenario.reason)
    await expect(row).toContainText(affected)
    await expect(button(page,'Show comparison')).toBeDisabled()
    await expect(button(page,'Export links')).toBeDisabled()
    await row.getByRole('button',{name:/Unlink/}).click()
    await expect(row).toHaveCount(0)
    const retained = original.filter((link:{discordId:string})=>link.discordId !== affected)
    expect(retained).toHaveLength(2)
    expect(await exportLinks()).toEqual(retained)
    await click('Show comparison')
    await expect(page.locator('.comparison')).toContainText('Differences')
  })
}

test('difference filters combine, reset and stay in the current project', async ({page})=>{
  await pick(page)
  const click = (name:string) => button(page,name).click()
  await click('Compare server')
  const capture = clubCapture()
  const load = () => page.getByLabel('Discord capture',{exact:true}).setInputFiles(comparisonFile(capture))
  await load()
  for (const name of ['Coach','Club','training']) await click('Link '+name)
  capture.state.channels[1].name = 'old-training'
  await load()
  await click('Show comparison')
  const panel = page.locator('.comparison')
  const rows = panel.locator('details')
  const search = panel.getByLabel('Search differences')
  const kind = panel.getByLabel('Resource type')
  const action = panel.getByLabel('Change type')
  const check = async (count:number) => {
    await expect(panel.getByRole('status')).toHaveText(count+' of 3 shown')
    await expect(rows).toHaveCount(count)
  }
  await check(3)
  await expect(action).toContainText('permissions (2)')
  await page.setViewportSize({width:360,height:800})
  await kind.selectOption('text')
  await check(2)
  await action.selectOption('permissions')
  await search.fill(' TRAIN ')
  await check(1)
  await expect(rows.locator('summary')).toContainText('permissions · text · training')
  await search.fill('Club')
  await check(0)
  await expect(panel.getByText('No differences match these filters.')).toBeVisible()
  expect(await panel.locator('.admin-body').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(3)
  await click('Reset filters')
  await check(3)
  await search.fill('Club')
  await page.setViewportSize({width:1280,height:800})
  await page.getByTitle('Switch project').click()
  await page.getByRole('dialog').getByText('Orbit Community').click()
  await click('Compare server')
  await click('Try an example')
  await expect(search).toHaveValue('')
  await expect(rows.first()).toBeVisible()
})

test('linking items clears only difference filters that disappear', async ({page})=>{
  await pick(page)
  const click = (name:string) => button(page,name).click()
  await click('Compare server')
  await page.getByLabel('Discord capture',{exact:true}).setInputFiles(comparisonFile(clubCapture()))
  await click('Link Club')
  await click('Show comparison')
  const panel = page.locator('.comparison')
  const kind = panel.getByLabel('Resource type')
  const action = panel.getByLabel('Change type')
  const status = panel.getByRole('status')
  await kind.selectOption('role')
  await action.selectOption('conflict')
  await expect(status).toHaveText('1 of 3 shown')

  await click('Review links')
  await click('Link Coach')
  await click('Show comparison')
  await expect(kind).toHaveValue('')
  await expect(action).toHaveValue('conflict')
  await expect(status).toHaveText('1 of 2 shown')
  await expect(panel.locator('summary')).toContainText('conflict · text · training')

  await kind.selectOption('text')
  await panel.getByLabel('Search differences').fill('train')
  await click('Review links')
  await click('Link training')
  await click('Show comparison')
  await expect(kind).toHaveValue('text')
  await expect(action).toHaveValue('')
  await expect(panel.getByLabel('Search differences')).toHaveValue('train')
  await expect(status).toHaveText('1 of 2 shown')
  await expect(panel.locator('summary')).toContainText('permissions · text · training')
})

test('review and confirm only explicitly selected suggestions in narrow tabs', async ({page})=>{
  await pick(page)
  await button(page,'Compare server').click()
  const load = () => page.getByLabel('Discord capture',{exact:true}).setInputFiles(comparisonFile(clubCapture()))
  await load()
  const panel = page.locator('.comparison')
  const choices = panel.getByRole('checkbox')
  const confirm = panel.getByRole('button',{name:/Confirm selected/})
  await expect(panel).toContainText('Open · 3')
  await expect(choices).toHaveCount(2)
  await expect(confirm).toBeDisabled()
  await choices.first().check()
  await load()
  await expect(confirm).toBeDisabled()
  await choices.first().check()
  const filter = page.getByLabel('Filter draft items')
  await filter.fill('Club')
  await expect(confirm).toBeDisabled()
  await filter.clear()
  await choices.first().check()
  await choices.last().check()
  await expect(confirm).toHaveText('Confirm selected (2)')
  await expect(panel).toContainText('Confirmed · 0')
  await page.setViewportSize({width:360,height:720})
  expect(await panel.locator('.link-list').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(3)
  await confirm.click()
  await expect(panel).toContainText('Confirmed · 2')
  await expect(panel).toContainText('Open · 1')
  await expect(button(page,'Link training')).toBeVisible()
  await expect(choices).not.toBeChecked()
  await expect(confirm).toBeDisabled()
  await choices.check()
  await page.setViewportSize({width:1280,height:800})
  await page.getByTitle('Switch project').click()
  await page.getByRole('dialog').getByText('Orbit Community').click()
  await button(page,'Compare server').click()
  await expect(panel).not.toContainText('Club preview')
  await expect(confirm).toHaveCount(0)
  expect(await page.evaluate(()=>(window as any).host.writes)).toEqual([])
})

test('manual matching excludes the hidden suggestion from batch confirmation', async ({page})=>{
  await pick(page)
  await button(page,'Compare server').click()
  await page.getByLabel('Discord capture',{exact:true}).setInputFiles(comparisonFile(clubCapture()))
  const panel = page.locator('.comparison')
  const coach = panel.locator('.match').filter({hasText:'Coach'})
  const confirm = panel.getByRole('button',{name:/Confirm selected/})
  await coach.getByRole('checkbox').check()
  await coach.getByRole('button',{name:'Choose'}).click()
  await expect(page.getByLabel('Match Coach')).toHaveValue('')
  await expect(coach.getByRole('checkbox')).toHaveCount(0)
  await expect(confirm).toBeDisabled()
  await panel.getByRole('checkbox',{name:/Select Club/}).check()
  await expect(confirm).toHaveText('Confirm selected (1)')
  await confirm.click()
  await expect(panel).toContainText('Confirmed · 1')
  await expect(button(page,'Link Coach')).toBeVisible()
  await expect(coach.getByRole('checkbox')).not.toBeChecked()
  await expect(button(page,'Link training')).toBeVisible()
})

test('report downloads match the full private preview and clear on project switch', async ({page})=>{
  await pick(page)
  const click = (name:string) => button(page,name).click()
  await click('Compare server')
  const capture = clubCapture()
  Object.assign(capture.state.channels[1], {settings:{topic:'PRIVATE_CAPTURE_TOPIC'}})
  await page.getByLabel('Discord capture',{exact:true}).setInputFiles(comparisonFile(capture))
  await click('Show comparison')
  await page.getByLabel('Search differences').fill('no-such-item')
  await expect(page.getByText('No differences match these filters.')).toBeVisible()
  await expect(button(page,'Download Markdown')).toHaveCount(0)
  await page.setViewportSize({width:360,height:720})
  await click('Preview report')
  const preview = page.getByLabel('Report preview')
  for (const format of ['Markdown','JSON']) {
    await page.getByLabel('Report format').selectOption({label:format})
    const content = await preview.inputValue()
    expect(content).not.toMatch(/PRIVATE_CAPTURE_TOPIC|Club preview|123456789012345678|\/active\//)
    expect(content).toContain('training')
    if (format==='JSON') {
      const report = JSON.parse(content)
      expect(report.openLinks).toHaveLength(3)
      expect(report.conflicts).toHaveLength(2)
      expect(report.changes.some((row:{action:string})=>row.action==='create')).toBe(true)
    } else expect(content).toContain('## Conflicts')
    const downloading = page.waitForEvent('download')
    await click('Download '+format)
    const file = await downloading
    expect(file.suggestedFilename()).toBe('server-comparison.'+(format==='JSON'?'json':'md'))
    expect(await readFile(await file.path(),'utf8')).toBe(content)
    expect(await page.locator('.comparison .admin-body').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(3)
  }
  await click('Review links')
  await expect(preview).toHaveCount(0)
  await click('Link Coach')
  await click('Show comparison')
  await click('Preview report')
  await expect(preview).toHaveValue(/Open links · 2/)
  await page.setViewportSize({width:1280,height:800})
  await page.getByTitle('Switch project').click()
  await page.getByRole('dialog').getByText('Orbit Community').click()
  await click('Compare server')
  await expect(button(page,'Try an example')).toBeVisible()
  await expect(preview).toHaveCount(0)
  expect(await page.evaluate(()=>(window as any).host.writes)).toEqual([])
})

test('Mango checkpoints survive remount and preserve the linked file and baseline', async ({page}) => {
  await pick(page)
  await button(page,'Checkpoints').click()
  await page.getByLabel('Checkpoint name').fill('Before rename')
  await button(page,'Save checkpoint').click()
  await expect(page.getByText('Checkpoint saved locally.')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByLabel('Channel name').fill('draft')
  await page.getByLabel('Channel name').blur()
  await expect(page.getByText('Saved locally',{exact:true})).toBeVisible()
  await page.evaluate(() => (window as any).host.mount())
  await expect(page.getByLabel('Channel name')).toHaveValue('draft')
  await button(page,'Checkpoints').click()
  await button(page,'Review').click()
  await expect(page.getByRole('dialog')).toContainText('Rename channel')
  await button(page,'Confirm restore').click()
  await expect(page.getByLabel('Channel name')).toHaveValue('training')
  await expect(workspace(page)).toHaveText('Linked')
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
})

test('Bot Management saves only the current review, verifies it and reopens the linked file', async ({page}) => {
  await page.setViewportSize({width:1440,height:950})
  await openManagement(page)
  await button(page,'Bot Management').click()
  const disk = () => page.evaluate(() => (window as any).host.files)
  const before = await disk()
  const path = '/projects/Orbit/config/bot.json'
  const tickets = page.getByRole('switch',{name:'Tickets'})
  const review = button(page,'Review changes')
  const save = button(page,'Save reviewed changes')
  await tickets.press('Space')
  await review.press('Enter')
  await expect(page.getByRole('heading',{name:'Review changes'})).toBeFocused()
  await expect(page.locator('.bot-impact')).toContainText('allow new tickets')
  await page.getByRole('switch',{name:'Polls'}).press('Enter')
  await expect(save).toHaveCount(0)
  await review.click()
  await expect(page.locator('.bot-impact')).toHaveCount(2)
  await page.setViewportSize({width:375,height:760})
  await page.getByText('Compare JSON',{exact:true}).click()
  expect(await page.locator('.bot-management .admin-body').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await button(page,'Cancel changes').click()
  await expect(tickets).not.toBeChecked()
  expect(await disk()).toEqual(before)
  await tickets.press('Enter')
  await review.press('Space')
  await save.press('Enter')
  await expect(page.getByText('Saved and verified config/bot.json.')).toBeVisible()
  const expected = JSON.parse(before[path])
  expected.modules.tickets = true
  expect(await disk()).toEqual({...before,[path]:JSON.stringify(expected,null,2)+'\n'})
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual([path])
  await button(page,'Open Tickets exercise').click()
  await expect(button(page,'Open ticket')).toBeVisible()
  await page.setViewportSize({width:1440,height:950})
  await page.evaluate(() => (window as any).host.mount())
  await button(page,'Bot Management').click()
  await expect(tickets).toBeChecked()
  await expect(page.getByText('Saved settings',{exact:true})).toBeVisible()
})

test('Bot Management refuses an unseen external edit on confirmation and preserves the draft on reload', async ({page}) => {
  await openManagement(page)
  await button(page,'Bot Management').click()
  const tickets = page.getByRole('switch',{name:'Tickets'})
  await tickets.check()
  await button(page,'Review changes').click()
  await page.evaluate(() => {
    const h = (window as any).host
    const path = h.root + '/config/bot.json'
    const external = JSON.parse(h.files[path])
    external.modules.polls = false
    h.files[path] = JSON.stringify(external)
  })
  await button(page,'Save reviewed changes').click()
  await expect(page.getByRole('alert')).toContainText('module file changed')
  await button(page,'Reload').click()
  await expect(tickets).toBeChecked()
  await expect(button(page,'Review changes')).toBeDisabled()
  await page.getByText('Compare with saved settings').click()
  await expect(page.locator('.bot-status details .bot-change').filter({hasText:'Polls'})).toContainText('Saved off')
  await button(page,'Cancel changes').click()
  await expect(tickets).not.toBeChecked()
  await expect(page.getByRole('switch',{name:'Polls'})).not.toBeChecked()
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
})

test('Bot Management refresh revokes staff access even with broken messages and preserves the exercise', async ({page}) => {
  await openManagement(page)
  await button(page,'Events').click()
  const actor = page.getByLabel('Act as',{exact:true})
  await actor.selectOption('guide')
  await button(page,'Advance').click()
  await button(page,'Progress').click()
  await expect(page.getByRole('dialog')).toContainText('1 action · Clock +10 min')
  await button(page,'Close progress').click()
  await button(page,'Bot Management').click()
  await page.evaluate(() => {
    const h = (window as any).host
    const path = h.root + '/config/permissions.json'
    h.originalRoster = h.files[path]
    const permissions = JSON.parse(h.files[path])
    permissions.members[1].roleIds = []
    h.files[path] = JSON.stringify(permissions)
    h.files[h.root+'/config/messages.json'] = '{'
  })
  await page.locator('.bot-heading button').click()
  await expect(page.getByRole('alert')).toContainText('config/messages.json')
  await button(page,'Events').click()
  await expect(actor).not.toContainText('Staff')
  await expect(button(page,'Progress')).toHaveCount(0)
  await expect(button(page,'Advance')).toHaveCount(0)
  await page.evaluate(() => {
    const h = (window as any).host
    delete h.files[h.root+'/config/messages.json']
    h.files[h.root+'/config/permissions.json'] = h.originalRoster
    h.change(h.root)
  })
  await expect(button(page,'Progress')).toBeVisible()
  await expect(page.locator('.admin-tools')).toContainText('10 min')
})

for (const activation of ['mouse', 'Space', 'Enter']) {
  test('Bot Management keeps Tickets consistent after the same external change with ' + activation, async ({page}) => {
    await openManagement(page)
    await button(page,'Bot Management').click()
    const tickets = page.getByRole('switch',{name:'Tickets'})
    const label = page.locator('.bot-row label').filter({has:tickets})
    const activate = () => activation === 'mouse' ? tickets.click() : tickets.press(activation)
    async function check(enabled: boolean, pending: boolean, saved: boolean) {
      await expect(tickets).toBeChecked({checked:enabled})
      await expect(label).toHaveText(enabled ? 'Enabled' : 'Disabled')
      await expect(page.locator('.bot-total small')).toHaveText((enabled ? '7' : '6') + ' of 7 enabled' + (pending ? ' in draft' : ''))
      await expect(page.locator('.bot-status h3')).toHaveText(pending ? '1 pending change' : 'Saved settings')
      await expect(page.locator('.bot-impact')).toHaveCount(pending ? 1 : 0)
      expect(await page.evaluate(() => {
        const h = (window as any).host
        return JSON.parse(h.files[h.root+'/config/bot.json']).modules.tickets
      })).toBe(saved)
    }

    await check(false,false,false)
    await activate()
    await check(true,true,false)
    await page.evaluate(() => {
      const h = (window as any).host
      const path = h.root + '/config/bot.json'
      const config = JSON.parse(h.files[path])
      config.modules.tickets = true
      h.files[path] = JSON.stringify(config)
    })
    await button(page,'Reload').click()
    await expect(page.getByRole('alert')).toContainText('module file changed')
    await check(true,true,true)

    // Undoing the draft now reveals the same enabled value in the newer file.
    await activate()
    await check(true,false,true)
    await expect(tickets).toBeFocused()
    await button(page,'Reload').click()
    await check(true,false,true)
    await activate()
    await check(false,true,true)
    expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
  })
}

for (const outcome of ['cancel', 'save', 'failed save']) {
  test('Bot Management returns focus and accepts slash immediately after ' + outcome, async ({page}) => {
    await openManagement(page)
    await button(page,'Bot Management').click()
    await page.getByRole('switch',{name:'Tickets'}).press('Space')
    await button(page,'Review changes').press('Enter')
    if (outcome === 'failed save') {
      await page.evaluate(() => {
        const h = (window as any).host
        h.files[h.root+'/config/bot.json'] += ' '
      })
    }
    await button(page,outcome === 'cancel' ? 'Cancel changes' : 'Save reviewed changes').press('Enter')
    if (outcome === 'failed save') await expect(page.getByRole('alert')).toContainText('module file changed')
    if (outcome === 'save') await expect(page.getByText('Saved and verified config/bot.json.')).toBeVisible()
    const status = page.locator('.bot-status h3')
    await expect(status).toHaveText(outcome === 'failed save' ? '1 pending change' : 'Saved settings')
    await expect(status).toBeFocused()
    await page.keyboard.press('/')
    await expect(page.getByLabel('Search tasks, channels and roles')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(status).toBeFocused()
  })
}

test('Bot Management keeps search accessible when saving discovers an invalid file', async ({page}) => {
  await openManagement(page)
  await button(page,'Bot Management').click()
  await page.getByRole('switch',{name:'Tickets'}).press('Space')
  await button(page,'Review changes').press('Enter')
  await page.evaluate(() => {
    const h = (window as any).host
    h.files[h.root+'/config/bot.json'] = '{'
  })
  const unavailable = page.getByRole('heading',{name:'Bot settings unavailable'})
  for (const action of ['Save reviewed changes', 'Cancel changes']) {
    await button(page,action).press('Enter')
    await expect(unavailable).toBeFocused()
    await page.keyboard.press('/')
    await expect(page.getByLabel('Search tasks, channels and roles')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(unavailable).toBeFocused()
  }
  await expect(button(page,'Cancel changes')).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
})

async function holdRead(page: Page, file: string, notify = false) {
  await page.evaluate(({file,notify}) => {
    const h = (window as any).host
    h.resume = null
    h.hold = h.root + '/config/' + file
    if (notify) h.change(h.root)
  }, {file,notify})
}

async function releaseRead(page: Page) {
  await page.waitForFunction(() => !!(window as any).host.resume)
  // Let Chromium apply focus changes caused by disabling or removing controls.
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => {
    (window as any).host.resume()
    resolve()
  })))
}

const checkingAccess = (page:Page) => page.locator('.admin').getByRole('status').filter({hasText:'Checking'})

// Hold references from before the refresh to exercise the guards even after
// Vue has removed the controls or moved the practice form into KeepAlive.
async function rememberActions(page:Page, names:string[]) {
  for (const name of names) {
    await button(page,name).evaluate(node => {
      const h = (window as any).host
      h.actions ??= []
      h.actions.push(node)
    })
  }
}

async function tryStaleActions(page:Page) {
  await page.waitForFunction(() => !!(window as any).host.resume)
  await expect(checkingAccess(page)).toBeInViewport({ratio:1})
  await expect(page.locator('.admin [role=alert]')).toHaveCount(0)
  await page.evaluate(() => {
    const h = (window as any).host
    for (const control of h.actions) control.dispatchEvent(new MouseEvent('click', { bubbles:true }))
    h.actions = []
  })
}

async function checkOnWindowFocus(page:Page, file = 'permissions.json') {
  await holdRead(page,file)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.waitForFunction(() => !!(window as any).host.resume)
  await expect(checkingAccess(page)).toBeVisible()
}

async function startSimulationImport(page:Page) {
  await openManagement(page)
  await button(page,'Events').press('Enter')
  await page.getByLabel('Act as',{exact:true}).selectOption('guide')
  await page.getByLabel('Event title').fill('Orbit meetup')
  await button(page,'Schedule event').press('Enter')
  await button(page,'Progress').press('Enter')
  const download = page.waitForEvent('download')
  await button(page,'Export simulation').click()
  const file = await (await download).path()
  await page.keyboard.press('Escape')
  await button(page,'Advance').press('Space')
  await button(page,'Progress').press('Enter')
  const chooser = page.waitForEvent('filechooser')
  await button(page,'Import simulation').press('Enter')
  return { chooser:await chooser, file }
}

for (const timing of ['during','after']) {
  test('Window focus preserves a simulation selected ' + timing + ' a permission check until explicit restore', async ({page}) => {
    const { chooser, file } = await startSimulationImport(page)
    await checkOnWindowFocus(page)
    if (timing === 'during') await chooser.setFiles(file)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(button(page,'Restore simulation')).toHaveCount(0)
    await expect(page.locator('.admin-tools')).toContainText('10 min')
    await releaseRead(page)
    await expect(checkingAccess(page)).toHaveCount(0)
    if (timing === 'after') await chooser.setFiles(file)
    const dialog = page.getByRole('dialog',{name:'Simulation progress'})
    await expect(dialog).toContainText('1 saved action · Clock +0 min')
    await expect(page.locator('.admin-tools')).toContainText('10 min')
    await button(page,'Restore simulation').press('Enter')
    await expect(page.locator('.admin-tools')).toContainText('0 min')
    await expect(page.getByText('Orbit meetup · Upcoming')).toBeVisible()
    expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
  })
}

test('Window focus drops a pending simulation import when staff access is revoked', async ({page}) => {
  const { chooser, file } = await startSimulationImport(page)
  await checkOnWindowFocus(page)
  await chooser.setFiles(file)
  await page.evaluate(() => {
    const h = (window as any).host
    const path = h.root + '/config/permissions.json'
    h.roster = h.files[path]
    const permissions = JSON.parse(h.roster)
    permissions.members[1].roleIds = []
    h.files[path] = JSON.stringify(permissions)
  })
  await releaseRead(page)
  await expect(page.getByRole('alert')).toContainText('Project permissions changed')
  await expect(page.getByRole('status').filter({hasText:'Import cancelled'})).toBeVisible()
  await expect(button(page,'Progress')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.evaluate(() => {
    const h = (window as any).host
    h.files[h.root+'/config/permissions.json'] = h.roster
    h.change(h.root)
  })
  await expect(button(page,'Progress')).toBeEnabled()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.admin-tools')).toContainText('10 min')
  expect(await page.evaluate(() => (window as any).host.backups)).toEqual({})
})

test('Window focus drops the pending import on a Mango project switch even if the old read finishes later', async ({page}) => {
  const { chooser, file } = await startSimulationImport(page)
  await checkOnWindowFocus(page)
  await chooser.setFiles(file)
  const switchProject = (name:string) => page.evaluate(name => {
    const h = (window as any).host
    h.root = '/projects/' + name
    h.projectChanged(h.root)
  },name)
  await switchProject('Tulip')
  await expect(page.getByText('This project is inactive')).toBeVisible()
  await switchProject('Orbit')
  await button(page,'Events').click()
  await expect(page.getByLabel('Act as',{exact:true})).toBeVisible()
  await releaseRead(page)
  await page.getByLabel('Act as',{exact:true}).selectOption('guide')
  await expect(button(page,'Progress')).toBeEnabled()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await button(page,'Progress').click()
  await expect(button(page,'Import simulation')).toBeEnabled()
  await expect(button(page,'Restore simulation')).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
})

test('Window focus discards a late simulation file read and rechecks the selection before review', async ({page}) => {
  const { chooser, file } = await startSimulationImport(page)
  await page.evaluate(() => {
    const original = File.prototype.arrayBuffer
    File.prototype.arrayBuffer = async function() {
      File.prototype.arrayBuffer = original
      await new Promise(resolve => { (window as any).host.finishFile = resolve })
      return new TextEncoder().encode('{}').buffer
    }
  })
  await chooser.setFiles(file)
  await page.waitForFunction(() => !!(window as any).host.finishFile)
  await checkOnWindowFocus(page)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await releaseRead(page)
  const review = page.getByRole('heading',{name:'Replace the current exercise?'})
  await expect(review).toBeFocused()
  await page.evaluate(() => (window as any).host.finishFile())
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(review).toBeFocused()
  await button(page,'Cancel').press('Enter')
  await page.keyboard.press('Escape')
  await expect(page.locator('.admin-tools')).toContainText('10 min')
})

test('Window focus validates a pending import against newly disabled modules', async ({page}) => {
  const { chooser, file } = await startSimulationImport(page)
  await checkOnWindowFocus(page,'bot.json')
  await chooser.setFiles(file)
  await page.evaluate(() => {
    const h = (window as any).host
    const path = h.root + '/config/bot.json'
    const config = JSON.parse(h.files[path])
    config.modules.events = false
    h.files[path] = JSON.stringify(config)
  })
  await releaseRead(page)
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('events module is disabled')
  await expect(button(page,'Restore simulation')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('.admin-tools')).toContainText('10 min')
  await expect(button(page,'Schedule event')).toHaveCount(0)
})

for (const action of ['Review settings','Export community.json']) {
  test('Window focus restores keyboard access from Onboarding ' + action, async ({page}) => {
    await openManagement(page)
    await button(page,'Onboarding').press('Enter')
    const template = page.getByLabel('Message template')
    await template.fill('Ready for launch, {member}?')
    const control = button(page,action)
    await control.focus()
    await checkOnWindowFocus(page)
    await expect(control).toBeDisabled()
    await expect(checkingAccess(page)).toBeFocused()
    await releaseRead(page)
    await expect(control).toBeFocused()
    await page.keyboard.press('/')
    await expect(page.getByLabel('Search tasks, channels and roles')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(control).toBeFocused()
    await checkOnWindowFocus(page)
    await template.focus()
    await releaseRead(page)
    await expect(control).toBeEnabled()
    await expect(template).toBeFocused()
    expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
  })
}

test('Window focus keeps the permission matrix filters and selection only for the same roster', async ({page}) => {
  await openManagement(page)
  await page.evaluate(() => {
    const h = (window as any).host
    const path = h.root + '/config/permissions.json'
    const permissions = JSON.parse(h.files[path])
    permissions.roles[1].permissions = ['SendMessages']
    h.files[path] = JSON.stringify(permissions)
    h.change(h.root)
  })
  await button(page,'Permissions').press('Enter')
  await button(page,'Compare profiles').press('Enter')
  const permission = page.getByRole('combobox',{name:'Permission',exact:true})
  const differences = page.getByLabel('Differences only')
  await permission.selectOption('SendMessages')
  await differences.check()
  const cell = button(page,'guide · Community · rules · Allow')
  await cell.press('Space')
  await expect(cell).toHaveAttribute('aria-pressed','true')
  await checkOnWindowFocus(page)
  await expect(page.locator('.admin table')).toHaveCount(0)
  await expect(page.locator('.admin')).not.toContainText('guide')
  await releaseRead(page)
  await expect(button(page,'Compare profiles')).toHaveAttribute('aria-pressed','true')
  await expect(permission).toHaveValue('SendMessages')
  await expect(differences).toBeChecked()
  await expect(cell).toHaveAttribute('aria-pressed','true')
  await expect(page.getByText(/guide · Community \/ rules/)).toBeVisible()
  await checkOnWindowFocus(page)
  await page.evaluate(() => {
    const h = (window as any).host
    const path = h.root + '/config/permissions.json'
    const permissions = JSON.parse(h.files[path])
    permissions.members.pop()
    h.files[path] = JSON.stringify(permissions)
  })
  await releaseRead(page)
  await expect(button(page,'View as')).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('.admin')).not.toContainText('guide')
  await button(page,'Compare profiles').press('Enter')
  await expect(permission).toHaveValue('ViewChannel')
  await expect(page.getByRole('columnheader',{name:'guide'})).toHaveCount(0)
})

test('Opening a linked exercise never exposes demo staff during a delayed profile read or marker failure', async ({page}) => {
  await openManagement(page)
  await holdRead(page,'permissions.json')
  await button(page,'Events').click()
  await page.waitForFunction(() => !!(window as any).host.resume)
  const actor = page.getByLabel('Act as',{exact:true})
  await expect(page.getByRole('status').filter({hasText:'Reading project settings'})).toBeVisible()
  await expect(actor).toHaveCount(0)
  await expect(button(page,'Advance')).toHaveCount(0)
  await releaseRead(page)
  await expect(actor).toHaveValue('visitor')
  await expect(actor).toContainText('guide · Staff')
  await page.evaluate(() => {
    const h = (window as any).host
    h.unreadable = h.root + '/discord-designer.json'
  })
  await button(page,'Reload').click()
  await button(page,'Discard and reload').click()
  await expect(page.getByText('Cannot load project profiles.',{exact:false})).toBeVisible()
  await expect(actor).toHaveCount(0)
  await expect(button(page,'Advance')).toHaveCount(0)
  await page.evaluate(() => { (window as any).host.unreadable = undefined })
  await button(page,'Reload').click()
  await expect(actor).toHaveValue('visitor')
  await expect(actor).toContainText('guide · Staff')
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
})

test('Delayed permissions check closes Progress and prevents revoked staff actions until the roster returns', async ({page}) => {
  await openManagement(page)
  const downloads:string[] = []
  page.on('download', file => downloads.push(file.suggestedFilename()))
  await button(page,'Events').press('Enter')
  const actor = page.getByLabel('Act as',{exact:true})
  const title = page.getByLabel('Event title')
  await actor.selectOption('guide')
  await title.fill('Orbit meetup')
  await button(page,'Schedule event').press('Enter')
  await title.fill('Future orbit')
  await button(page,'Advance').press('Space')
  await rememberActions(page,['Schedule event','Cancel event','Advance','Progress'])
  await button(page,'Progress').press('Enter')
  const dialog = page.getByRole('dialog',{name:'Simulation progress'})
  await expect(dialog).toContainText('2 actions · Clock +10 min')
  await rememberActions(page,['Save locally','Export simulation'])
  await button(page,'Export simulation').focus()
  await holdRead(page,'permissions.json')
  const suspended = await page.evaluate(async () => {
    const h = (window as any).host
    const path = h.root + '/config/permissions.json'
    h.roster = h.files[path]
    const permissions = JSON.parse(h.roster)
    permissions.members[1].roleIds = []
    h.files[path] = JSON.stringify(permissions)
    h.change(h.root)
    // Vue must close the dialog in its next render, before any debounce timer.
    await Promise.resolve()
    return !!document.querySelector('.admin-checking') && !document.querySelector('dialog[open]')
  })
  expect(suspended).toBe(true)
  await tryStaleActions(page)
  await expect(dialog).toHaveCount(0)
  await expect(checkingAccess(page)).toBeFocused()
  await expect(actor).toHaveCount(0)
  for (const name of ['Progress','Advance','Schedule event','Cancel event','Save locally','Export simulation'])
    await expect(button(page,name)).toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect(page.locator('.admin-tools')).toContainText('10 min')
  expect(await page.evaluate(() => (window as any).host.backups)).toEqual({})
  await releaseRead(page)
  await expect(actor).toHaveValue('guide')
  await expect(actor).not.toContainText('Staff')
  await expect(page.getByRole('alert')).toContainText('Project permissions changed')
  for (const name of ['Progress','Advance','Schedule event']) await expect(button(page,name)).toHaveCount(0)
  await page.evaluate(() => {
    const h = (window as any).host
    h.files[h.root+'/config/permissions.json'] = h.roster
    h.change(h.root)
  })
  await expect(title).toHaveValue('Future orbit')
  await expect(page.getByText('Orbit meetup · Upcoming')).toBeVisible()
  await button(page,'Progress').press('Space')
  await expect(dialog).toContainText('2 actions · Clock +10 min')
  await page.keyboard.press('Escape')
  expect(downloads).toEqual([])
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
})

test('Delayed module check hides private Tickets, then keeps disabled records readable and the draft intact at 320px', async ({page}) => {
  await openManagement(page)
  const downloads:string[] = []
  page.on('download', file => downloads.push(file.suggestedFilename()))
  async function tickets(enabled:boolean) {
    await page.evaluate(enabled => {
      const h = (window as any).host
      const path = h.root + '/config/bot.json'
      const config = JSON.parse(h.files[path])
      config.modules.tickets = enabled
      h.files[path] = JSON.stringify(config)
      h.change(h.root)
    },enabled)
  }
  await tickets(true)
  await button(page,'Tickets').press('Enter')
  await page.getByLabel('Subject').fill('Missing invitation')
  await page.getByLabel('Request',{exact:true}).fill('Please resend the invitation.')
  await button(page,'Open ticket').press('Space')
  await page.getByLabel('Act as',{exact:true}).selectOption('guide')
  await button(page,'Claim ticket').press('Enter')
  const reply = page.getByLabel('Reply or closing reason')
  await reply.fill('We will send a new one.')
  await page.addStyleTag({content:'body > main { height: 100dvh }'})
  await page.setViewportSize({width:320,height:720})
  await rememberActions(page,['Export transcript','Reply','Close ticket','Advance'])
  await button(page,'Reply').focus()
  await holdRead(page,'bot.json')
  await tickets(false)
  await tryStaleActions(page)
  await expect(checkingAccess(page)).toBeFocused()
  await expect(page.getByText('Please resend the invitation.')).toHaveCount(0)
  for (const name of ['Export transcript','Reply','Open ticket','Advance']) await expect(button(page,name)).toHaveCount(0)
  await expect(page.locator('.admin-tools')).toContainText('0 min')
  expect(await page.locator('.admin-view').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  await releaseRead(page)
  await expect(page.getByText(/Tickets module is disabled/)).toBeVisible()
  await expect(page.getByRole('heading',{name:'Tickets'})).toBeFocused()
  await expect(page.getByText('Please resend the invitation.')).toBeVisible()
  await expect(button(page,'Export transcript')).toBeEnabled()
  await expect(button(page,'Reply')).toHaveCount(0)
  await expect(button(page,'Open ticket')).toHaveCount(0)
  await tickets(true)
  await expect(reply).toHaveValue('We will send a new one.')
  await button(page,'Progress').press('Space')
  await expect(page.getByRole('dialog')).toContainText('2 actions · Clock +0 min')
  await page.keyboard.press('Escape')
  expect(downloads).toEqual([])
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
})

test('Delayed unchanged check cancels a restore, protects onboarding review and resumes the independent audit', async ({page}) => {
  await openManagement(page)
  const downloads:string[] = []
  page.on('download', file => downloads.push(file.suggestedFilename()))
  await button(page,'Administration').press('Enter')
  await page.getByLabel('Act as',{exact:true}).selectOption('guide')
  await button(page,'Progress').press('Enter')
  await button(page,'Save locally').press('Enter')
  await expect(page.getByText('Progress saved in Mango.')).toBeVisible()
  const backups = await page.evaluate(() => (window as any).host.backups)
  await page.keyboard.press('Escape')
  await button(page,'Advance').press('Enter')
  await button(page,'Progress').press('Enter')
  await button(page,'Resume saved').press('Enter')
  await rememberActions(page,['Restore simulation'])
  await holdRead(page,'permissions.json',true)
  await tryStaleActions(page)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.admin-tools')).toContainText('10 min')
  await button(page,'Permissions').press('Enter')
  await expect(checkingAccess(page)).toBeVisible()
  await expect(button(page,'Compare profiles')).toHaveCount(0)
  await releaseRead(page)
  await expect(button(page,'Compare profiles')).toBeEnabled()
  await button(page,'Onboarding').press('Enter')
  const template = page.getByLabel('Message template')
  await template.fill('Hello {member}, welcome aboard!')
  await button(page,'Review settings').press('Enter')
  await rememberActions(page,['Save reviewed settings','Export community.json'])
  await button(page,'Save reviewed settings').focus()
  await holdRead(page,'bot.json',true)
  await tryStaleActions(page)
  await expect(button(page,'Review settings')).toBeDisabled()
  await expect(button(page,'Export community.json')).toBeDisabled()
  await expect(button(page,'Save reviewed settings')).toHaveCount(0)
  await expect(page.getByText(/Reload valid project permissions/)).toHaveCount(0)
  await expect(page.getByLabel(/Accept #rules/)).toHaveCount(0)
  await template.focus()
  await releaseRead(page)
  await expect(button(page,'Review settings')).toBeEnabled()
  await expect(button(page,'Export community.json')).toBeEnabled()
  await expect(button(page,'Save reviewed settings')).toHaveCount(0)
  await expect(template).toBeFocused()
  await expect(template).toHaveValue('Hello {member}, welcome aboard!')
  await expect(page.locator('.admin-tools')).toContainText('10 min')
  expect(await page.evaluate(() => (window as any).host.backups)).toEqual(backups)
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
  expect(downloads).toEqual([])
})

test('Delayed permissions check invalidates a community save during the final comparison', async ({page}) => {
  await openManagement(page)
  await button(page,'Onboarding').press('Enter')
  const template = page.getByLabel('Message template')
  await template.fill('Ready for launch, {member}?')
  await button(page,'Review settings').press('Enter')
  await holdRead(page,'community.json')
  await button(page,'Save reviewed settings').press('Enter')
  await page.waitForFunction(() => !!(window as any).host.resume)
  await page.evaluate(() => {
    const h = (window as any).host
    h.finishComparison = h.resume
  })
  await holdRead(page,'permissions.json',true)
  await page.waitForFunction(() => !!(window as any).host.resume)
  await expect(checkingAccess(page)).toBeVisible()
  await page.evaluate(() => (window as any).host.finishComparison())
  await expect(page.getByText(/Save cancelled/)).toBeVisible()
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
  await releaseRead(page)
  await expect(template).toHaveValue('Ready for launch, {member}?')
  await button(page,'Review settings').press('Enter')
  await button(page,'Save reviewed settings').press('Enter')
  await expect(page.getByText('Saved and verified config/community.json.')).toBeVisible()
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual(['/projects/Orbit/config/community.json'])
})

test('Bot Management keeps the check visible at the last switch in a 320px tab', async ({page}) => {
  await openManagement(page)
  await page.addStyleTag({content:'body > main { height: 100dvh }'})
  await page.setViewportSize({width:320,height:680})
  await button(page,'Menu').press('Enter')
  await button(page,'Bot Management').press('Enter')
  const last = page.getByRole('switch',{name:'Playtesting'})
  await last.focus()
  await last.evaluate(el => el.scrollIntoView({block:'end'}))
  await expect(page.getByRole('heading',{name:'Bot Management'})).not.toBeInViewport()
  await holdRead(page,'bot.json',true)
  await page.waitForFunction(() => !!(window as any).host.resume)
  const status = page.locator('.bot-management').getByRole('status').filter({hasText:'Checking permissions and modules'})
  await expect(last).toBeDisabled()
  await expect(status).toBeInViewport({ratio:1})
  await expect(last).toBeInViewport({ratio:1})
  await page.locator('.bot-management .admin-body').evaluate(el => el.scrollTo(0,el.scrollHeight))
  await expect(status).toBeInViewport({ratio:1})
  await releaseRead(page)
  await expect(status).toHaveCount(0)
  await expect(last).toBeEnabled()
  await expect(last).toBeFocused()
  await expect(last).toBeInViewport({ratio:1})
  await page.keyboard.press('/')
  await expect(page.getByLabel('Search tasks, channels and roles')).toBeFocused()
})

for (const origin of ['switch', 'review', 'moved']) {
  test('Bot Management keeps keyboard access after delayed background refresh from ' + origin, async ({page}) => {
    await openManagement(page)
    await button(page,'Bot Management').click()
    const tickets = page.getByRole('switch',{name:'Tickets'})
    await tickets.press('Space')
    if (origin === 'review') {
      await button(page,'Review changes').press('Enter')
      await button(page,'Save reviewed changes').focus()
    }
    await holdRead(page,'bot.json',true)
    await expect(tickets).toBeDisabled()
    const link = button(page,'Open Tickets exercise')
    if (origin === 'moved') await link.focus()
    await releaseRead(page)
    await expect(tickets).toBeEnabled()
    await expect(tickets).toBeChecked()
    const target = origin === 'review' ? page.getByRole('heading',{name:'1 pending change'})
      : origin === 'moved' ? link : tickets
    await expect(target).toBeFocused()
    await expect(button(page,'Save reviewed changes')).toHaveCount(0)
    await page.keyboard.press('/')
    await expect(page.getByLabel('Search tasks, channels and roles')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(target).toBeFocused()
    expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
  })
}

for (const width of [320,1350]) {
  for (const [label, destination] of [
    ['Open Onboarding for Verification','Onboarding'],
    ['Open Tickets exercise','Tickets'],
    ['Check permissions','Permissions'],
  ] as const) {
    test('Bot Management keyboard shortcut to ' + destination + ' focuses first and repeat visits at ' + width + 'px', async ({page}) => {
      await openManagement(page)
      await page.addStyleTag({content:'body > main { height: 100dvh }'})
      await page.setViewportSize({width,height:720})
      await button(page,width === 320 ? 'Menu' : 'Find a task').press('Enter')
      const search = page.getByLabel('Search tasks, channels and roles')
      const heading = page.getByRole('heading',{name:destination,exact:true,level:1})
      for (const first of [true,false]) {
        await expect(search).toBeFocused()
        await search.fill('Bot Management')
        await page.keyboard.press('Enter')
        if (first) await holdRead(page,'community.json')
        await button(page,label).press('Enter')
        if (first) {
          await releaseRead(page)
          await expect(page.getByText('Reading project settings…')).toHaveCount(0)
        }
        await expect(heading).toBeFocused()
        await expect(heading).toBeInViewport({ratio:1})
        await page.keyboard.press('/')
        await expect(search).toBeFocused()
      }
      await page.keyboard.press('Escape')
      await expect(heading).toBeFocused()
    })
  }
}

async function reviewTickets(page: Page) {
  await button(page,'Bot Management').click()
  await page.getByRole('switch',{name:'Tickets'}).press('Space')
  await button(page,'Review changes').press('Enter')
  await expect(button(page,'Save reviewed changes')).toBeEnabled()
}

async function interruptBotReload(page: Page, problem: 'missing' | 'invalid') {
  await page.evaluate(problem => {
    const h = (window as any).host
    h.afterVerification = problem
    h.originalBot = h.files[h.root + '/config/bot.json']
  }, problem)
  await button(page,'Save reviewed changes').press('Enter')
  const alert = page.locator('.bot-management [role=alert]')
  await expect(alert).toContainText(problem === 'missing' ? 'Add a version 1 config/bot.json' : 'Check config/bot.json')
  await expect(alert).toContainText('after verification')
  // An immediate write notification is covered by the final reload. Also
  // deliver a late notification and verify the draft survives that check.
  await holdRead(page,'permissions.json',true)
  await expect(page.locator('.bot-management .admin-checking')).toContainText('Checking permissions and modules')
  await releaseRead(page)
  await expect(button(page,'Cancel changes')).toBeEnabled()
  await expect(alert).toContainText('after verification')
  await expect(page.getByText(/Saved and verified|Could not verify the save/)).toHaveCount(0)
  await expect(page.getByRole('heading',{name:'Bot settings unavailable'})).toBeFocused()
  await expect(page.locator('.bot-change')).toContainText('Tickets')
  await expect(page.locator('.bot-change')).toContainText('Draft Enabled')
  await expect(button(page,'Save reviewed changes')).toHaveCount(0)
  await expect(button(page,'Review changes')).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual(['/projects/Orbit/config/bot.json'])
}

for (const [problem, width] of [['missing',320], ['invalid',375]] as const) {
  test('Bot Management retains the draft when the file is ' + problem + ' after verification at ' + width + 'px', async ({page}) => {
    await openManagement(page)
    await page.addStyleTag({content:'body > main { height: 100dvh }'})
    await page.setViewportSize({width,height:700})
    const fits = async () => {
      expect(await page.locator('.bot-management .admin-body').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
    await button(page,'Menu').press('Enter')
    await page.keyboard.type('bot management')
    await page.keyboard.press('Enter')
    const tickets = page.getByRole('switch',{name:'Tickets'})
    await tickets.press('Space')
    await expect(tickets).toBeInViewport({ratio:1})
    await button(page,'Review changes').press('Enter')
    await expect(page.getByRole('heading',{name:'Review changes'})).toBeFocused()
    await fits()
    await interruptBotReload(page,problem)
    await fits()
    await page.keyboard.press('Shift+Tab')
    const reload = page.locator('.bot-heading button')
    await expect(reload).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('alert')).toContainText('after verification')
    await expect(button(page,'Cancel changes')).toBeEnabled()
    await page.evaluate(() => {
      const h = (window as any).host
      h.files[h.root + '/config/bot.json'] = h.originalBot
    })
    await reload.press('Enter')
    await expect(tickets).toBeChecked()
    await expect(page.locator('.bot-status h3')).toHaveText('1 pending change')
    await expect(button(page,'Save reviewed changes')).toHaveCount(0)
    await expect(button(page,'Review changes')).toBeEnabled()
    await fits()
    await button(page,'Review changes').press('Space')
    await button(page,'Save reviewed changes').press('Enter')
    await expect(page.getByText('Saved and verified config/bot.json.')).toBeVisible()
    await reload.press('Enter')
    await expect(tickets).toBeChecked()
    expect(await page.evaluate(() => (window as any).host.writes)).toEqual(Array(2).fill('/projects/Orbit/config/bot.json'))
  })
}

test('Bot Management cancels recovery without another write', async ({page}) => {
  await openManagement(page)
  await reviewTickets(page)
  await interruptBotReload(page,'missing')
  await button(page,'Cancel changes').press('Enter')
  await expect(page.locator('.bot-change')).toHaveCount(0)
  await expect(page.getByText(/after verification/)).toHaveCount(0)
  await expect(button(page,'Cancel changes')).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).host.writes)).toHaveLength(1)
})

test('Bot Management isolates a failed final reload when switching projects', async ({page}) => {
  await openManagement(page)
  await reviewTickets(page)
  await interruptBotReload(page,'invalid')
  await page.evaluate(() => {
    const h = (window as any).host
    h.root = '/projects/Tulip'
    h.projectChanged(h.root)
  })
  await expect(page.getByText('This project is inactive')).toBeVisible()
  await expect(page.locator('.bot-change')).toHaveCount(0)
  await page.evaluate(() => {
    const h = (window as any).host
    h.root = '/projects/Orbit'
    h.files[h.root + '/config/bot.json'] = h.originalBot
    h.projectChanged(h.root)
  })
  await button(page,'Bot Management').press('Enter')
  await expect(page.getByRole('switch',{name:'Tickets'})).not.toBeChecked()
  await expect(page.locator('.bot-status h3')).toHaveText('Saved settings')
  await expect(page.getByText(/after verification/)).toHaveCount(0)
  await expect(button(page,'Review changes')).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).host.writes)).toHaveLength(1)
})

for (const pending of [false, true]) {
  test('Bot Management isolates the active Mango project without a remount during ' + (pending ? 'save' : 'review'), async ({page}) => {
    await openManagement(page)
    await reviewTickets(page)
    if (pending) {
      await page.evaluate(() => {
        const h = (window as any).host
        h.hold = h.root + '/config/bot.json'
      })
      await button(page,'Save reviewed changes').press('Enter')
      await page.waitForFunction(() => !!(window as any).host.resume)
    }
    const switchProject = (name:string) => page.evaluate(name => {
      const h = (window as any).host
      h.root = '/projects/' + name
      h.projectChanged(h.root)
    },name)
    await switchProject('Tulip')
    await expect(page.getByText('This project is inactive')).toBeVisible()
    await expect(page.getByText('Orbit Workshop')).toHaveCount(0)
    await expect(page.getByRole('switch')).toHaveCount(0)
    await expect(button(page,'Save reviewed changes')).toHaveCount(0)
    await switchProject('Orbit')
    await button(page,'Bot Management').click()
    const tickets = page.getByRole('switch',{name:'Tickets'})
    await expect(tickets).not.toBeChecked()
    await tickets.focus()
    if (pending) await page.evaluate(() => (window as any).host.resume())
    await expect(page.locator('.bot-status h3')).toHaveText('Saved settings')
    await expect(button(page,'Review changes')).toHaveCount(0)
    await expect(button(page,'Save reviewed changes')).toHaveCount(0)
    await expect(tickets).toBeFocused()
    expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
  })
}

async function withdrawManagement(page: Page, delay = false) {
  await page.evaluate(delay => {
    const h = (window as any).host
    const path = h.root + '/discord-designer.json'
    const marker = JSON.parse(h.files[path])
    h.files[path] = JSON.stringify({...marker,botManagement:false})
    const file = h.root + '/config/permissions.json'
    const roster = JSON.parse(h.files[file])
    roster.members[1].roleIds = []
    h.files[file] = JSON.stringify(roster)
    if (delay) h.hold = file
    h.reads = []
  },delay)
}

for (const width of [320,1350]) {
  for (const draft of [false,true]) {
    const scenario = draft ? 'preserves chosen toolbar focus with a draft' : 'recovers lost switch focus without a draft'
    test('External Bot Management withdrawal ' + scenario + ' at ' + width + 'px', async ({page}) => {
      await openManagement(page)
      await page.addStyleTag({content:'body > main { height: 100dvh }'})
      await page.setViewportSize({width,height:720})
      const toolbar = button(page,width === 320 ? 'Menu' : 'Find a task')
      const search = page.getByLabel('Search tasks, channels and roles')
      await toolbar.press('Enter')
      await search.fill('Bot Management')
      await page.keyboard.press('Enter')
      const tickets = page.getByRole('switch',{name:'Tickets'})
      if (draft) await tickets.press('Space')
      else await tickets.focus()
      await expect(tickets).toBeFocused()

      await page.evaluate(() => {
        const h = (window as any).host
        h.hold = h.root + '/discord-designer.json'
        h.change(h.root)
      })
      await expect(tickets).toBeDisabled()
      await page.waitForFunction(() => !!(window as any).host.resume)
      await withdrawManagement(page)
      if (draft) {
        await toolbar.focus()
        await expect(toolbar).toBeFocused()
      }
      await releaseRead(page)
      await expect(page.locator('.bot-management')).toHaveCount(0)
      await expect(page.locator('.design-view')).toBeVisible()
      await expect(page.locator('.bot-withdrawn')).toHaveCount(draft ? 1 : 0)
      if (draft) await expect(button(page,'Discard bot draft')).toBeEnabled()
      await expect(toolbar).toBeFocused()
      await expect(toolbar).toBeInViewport({ratio:1})
      await page.keyboard.press('/')
      await expect(search).toBeFocused()
      await search.fill('Bot Management')
      await expect(button(page,'Bot Management')).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(toolbar).toBeFocused()
      expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
    })
  }
}

test('Bot Management shows a withdrawn save outside the page and requires a new review after recovery', async ({page}) => {
  await openManagement(page)
  await reviewTickets(page)
  await withdrawManagement(page)
  await button(page,'Save reviewed changes').press('Enter')
  const alert = page.locator('.bot-withdrawn')
  await expect(alert).toContainText('Bot settings were not saved')
  await expect(alert).toContainText('Bot Management was disabled')
  await expect(alert).toContainText('Your draft stays in this tab')
  await expect(alert).toBeFocused()
  await expect(button(page,'Bot Management')).toHaveCount(0)
  await expect(page.getByText('Saved locally',{exact:true})).toHaveCount(0)
  await expect(button(page,'Recheck access')).toBeEnabled()
  expect(await page.evaluate(() => (window as any).host.reads.some((path:string) => path.endsWith('/bot.json')))).toBe(false)
  await page.evaluate(() => {
    const h = (window as any).host
    const path = h.root + '/discord-designer.json'
    h.files[path] = JSON.stringify({...JSON.parse(h.files[path]),botManagement:true})
  })
  await button(page,'Recheck access').click()
  await expect(alert).toHaveCount(0)
  await button(page,'Bot Management').click()
  await expect(page.getByRole('switch',{name:'Tickets'})).toBeChecked()
  await expect(button(page,'Save reviewed changes')).toHaveCount(0)
  await expect(button(page,'Review changes')).toBeEnabled()
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
})

test('Bot Management withdrawal freezes stale staff actions until the independent roster check finishes', async ({page}) => {
  await openManagement(page)
  await button(page,'Events').click()
  const actor = page.getByLabel('Act as',{exact:true})
  await actor.selectOption('guide')
  await button(page,'Advance').click()
  await expect(page.locator('.admin-tools')).toContainText('10 min')
  await reviewTickets(page)
  await withdrawManagement(page,true)
  await button(page,'Save reviewed changes').click()
  await page.waitForFunction(() => !!(window as any).host.resume)
  await button(page,'Events').click()
  await expect(page.locator('.admin-tools')).toContainText('Simulation paused')
  await expect(button(page,'Progress')).toHaveCount(0)
  await expect(button(page,'Advance')).toHaveCount(0)
  await expect(actor).toHaveCount(0)
  await page.evaluate(() => (window as any).host.resume())
  await expect(actor).toHaveValue('guide')
  await expect(actor).not.toContainText('Staff')
  await expect(button(page,'Discard bot draft')).toBeEnabled()
  await button(page,'Discard bot draft').click()
  await expect(page.locator('.bot-withdrawn')).toHaveCount(0)
  await expect(page.locator('.admin-tools')).toContainText('10 min')
  await expect(button(page,'Progress')).toHaveCount(0)
  await expect(button(page,'Advance')).toHaveCount(0)
  await button(page,'Restart exercise').click()
  await button(page,'Confirm restart').click()
  await expect(actor).not.toContainText('Staff')
  await expect(button(page,'Advance')).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
})

for (const outcome of ['verified', 'unverified']) {
  test('Bot Management reports the write as ' + outcome + ' when access is withdrawn immediately afterward', async ({page}) => {
    await openManagement(page)
    await reviewTickets(page)
    await page.evaluate(outcome => { (window as any).host.withdrawOnWrite = outcome }, outcome)
    await button(page,'Save reviewed changes').press('Enter')
    const alert = page.locator('.bot-withdrawn')
    await expect(alert).toContainText('Bot Management was disabled')
    await expect(button(page,'Recheck access')).toBeEnabled()
    const expected = outcome === 'verified' ? 'Saved and verified config/bot.json.' : 'Could not verify the save. Check config/bot.json'
    await expect(alert).toContainText(expected)
    await expect(alert).not.toContainText('were not saved')
    await expect(button(page,'Discard bot draft')).toHaveCount(outcome === 'verified' ? 0 : 1)
    await button(page,'Recheck access').click()
    await expect(button(page,'Recheck access')).toBeEnabled()
    await expect(alert).toContainText(expected)
    await button(page,outcome === 'verified' ? 'Dismiss' : 'Discard bot draft').click()
    await expect(alert).toHaveCount(0)
    expect(await page.evaluate(() => {
      const h = (window as any).host
      const path = h.root + '/config/bot.json'
      return {writes:h.writes,enabled:JSON.parse(h.files[path]).modules.tickets}
    })).toEqual({writes:['/projects/Orbit/config/bot.json'],enabled:true})
  })
}

for (const action of ['Discard bot draft', 'Recheck access']) {
  test('Bot Management retains recovery after marker and read errors and restores focus at 320px after ' + action, async ({page}) => {
    await openManagement(page)
    await reviewTickets(page)
    await page.setViewportSize({width:320,height:680})
    await withdrawManagement(page)
    await button(page,'Save reviewed changes').press('Enter')
    const alert = page.locator('.bot-withdrawn')
    await expect(alert).toContainText('Bot settings were not saved')
    for (const [problem, message] of [
      ['invalid','Check discord-designer.json'],
      ['marker','Could not read the linked project'],
      ['module','Could not read the linked project'],
    ]) {
      await page.evaluate(problem => {
        const h = (window as any).host
        const marker = h.root + '/discord-designer.json'
        h.files[marker] = problem === 'invalid' ? '{' :
          JSON.stringify({autoLink:true,botManagement:true,administration:{staffRoleIds:['guides']}})
        h.unreadable = problem === 'marker' ? marker : problem === 'module' ? h.root + '/config/bot.json' : null
      },problem)
      await button(page,'Recheck access').press('Enter')
      await expect(alert).toContainText(message)
      await expect(alert).not.toContainText('Synthetic host error')
      await expect(alert).toContainText('Your draft stays in this tab')
      await expect(button(page,'Discard bot draft')).toBeEnabled()
      await expect(button(page,'Recheck access')).toBeEnabled()
      expect(await alert.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
    await page.evaluate(() => { (window as any).host.unreadable = null })
    await button(page,action).press('Enter')
    await expect(alert).toHaveCount(0)
    await expect(button(page,'Menu')).toBeFocused()
    await page.keyboard.press('/')
    await expect(page.getByLabel('Search tasks, channels and roles')).toBeFocused()
    await page.keyboard.press('Escape')
    await page.setViewportSize({width:1440,height:950})
    if (action === 'Discard bot draft') {
      await page.evaluate(() => {
        const h = (window as any).host
        h.change(h.root)
      })
    }
    await button(page,'Bot Management').click()
    await expect(page.getByRole('switch',{name:'Tickets'})).toBeChecked({checked:action === 'Recheck access'})
    await expect(button(page,'Save reviewed changes')).toHaveCount(0)
    expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
  })
}

async function notifyWithdrawal(page: Page) {
  await withdrawManagement(page)
  await page.evaluate(() => {
    const h = (window as any).host
    h.change(h.root)
  })
}

async function restoreManagement(page: Page) {
  await page.evaluate(() => {
    const h = (window as any).host
    const path = h.root + '/discord-designer.json'
    h.files[path] = JSON.stringify({...JSON.parse(h.files[path]),botManagement:true})
    h.change(h.root)
  })
}

for (const width of [320,1350]) {
  test.describe('External Bot Management focus at ' + width + 'px', () => {
    const opener = (page: Page) => button(page,width === 320 ? 'Menu' : 'Find a task')
    const search = (page: Page) => page.getByLabel('Search tasks, channels and roles')
    const tickets = (page: Page) => page.getByRole('switch',{name:'Tickets'})
    const notice = (page: Page) => page.locator('.bot-withdrawn')

    async function enterManagement(page: Page) {
      await expect(search(page)).toBeFocused()
      await search(page).fill('Bot Management')
      await page.keyboard.press('Enter')
      await expect(tickets(page)).toBeEnabled()
    }

    async function checkShortcut(page: Page, target: Locator) {
      await expect(target).toBeVisible()
      await expect(target).toBeInViewport({ratio:1})
      await expect(target).toBeFocused()
      await page.keyboard.press('/')
      await expect(search(page)).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(target).toBeFocused()
    }

    async function focusTickets(page: Page, draft = true) {
      if (draft) await tickets(page).press('Space')
      else await tickets(page).focus()
      await expect(tickets(page)).toBeChecked({checked:draft})
      await expect(tickets(page)).toBeFocused()
    }

    async function checkDraft(page: Page) {
      await opener(page).press('Enter')
      await enterManagement(page)
      await expect(tickets(page)).toBeChecked()
      await expect(page.getByRole('heading',{name:'1 pending change'})).toBeVisible()
      expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
    }

    test.beforeEach(async ({page}) => {
      await openManagement(page)
      await page.addStyleTag({content:'body > main { height: 100dvh }'})
      await page.setViewportSize({width,height:720})
      await opener(page).press('Enter')
      await enterManagement(page)
    })

    if (width === 1350) {
      for (const draft of [false,true]) {
        test('withdrawal removes the focused navigation entry ' + (draft ? 'with a draft' : 'without a draft'), async ({page}) => {
          await focusTickets(page,draft)
          await button(page,'Server design').press('Enter')
          const entry = button(page,'Bot Management')
          await entry.focus()
          await expect(entry).toBeFocused()
          await notifyWithdrawal(page)
          await expect(entry).toHaveCount(0)
          await expect(page.locator('.design-view')).toBeVisible()
          await checkShortcut(page,draft ? notice(page) : opener(page))
          expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
        })
      }
    }

    for (const term of ['bot','Bot Management']) {
      test('withdrawal removes the focused search result for ' + term, async ({page}) => {
        await focusTickets(page,false)
        await page.keyboard.press('/')
        await search(page).fill(term)
        await page.keyboard.press('Tab')
        await page.keyboard.press('Tab')
        const dialog = page.getByRole('dialog')
        const result = dialog.getByRole('button',{name:'Bot Management'})
        await expect(result).toBeFocused()
        await notifyWithdrawal(page)
        await expect(result).toHaveCount(0)
        await expect(search(page)).toBeFocused()
        await expect(search(page)).toHaveValue(term)
        // Enter intended for the removed result must not open another page.
        await page.keyboard.press('Enter')
        await expect(search(page)).toBeFocused()
        if (term === 'bot') {
          const permissions = dialog.getByRole('button',{name:'Permissions'})
          await page.keyboard.press('ArrowDown')
          await expect(permissions).toHaveAttribute('data-active','true')
        } else await expect(dialog).toContainText('No matches')
        await page.keyboard.press('Escape')
        await checkShortcut(page,opener(page))
      })
    }

    for (const height of [700,720]) {
      test('restoring access keeps the focused Moderation result fully visible at height ' + height, async ({page}) => {
        await page.setViewportSize({width,height})
        await focusTickets(page)
        await notifyWithdrawal(page)
        await expect(notice(page)).toBeFocused()
        await page.keyboard.press('/')
        await expect(search(page)).toBeFocused()
        await expect(search(page)).toHaveValue('')
        const dialog = page.getByRole('dialog')
        const management = dialog.getByRole('button',{name:'Bot Management'})
        const moderation = dialog.getByRole('button',{name:'Moderation'})
        await expect(management).toHaveCount(0)
        // Follow the keyboard path so Chromium sets the initial list scroll position.
        for (let i = 0; i < 15; i++) {
          if (await moderation.evaluate(el => el === document.activeElement)) break
          await page.keyboard.press('Tab')
        }
        await expect(moderation).toBeFocused()
        await restoreManagement(page)
        await expect(management).toHaveCount(1)
        await expect(moderation).toBeFocused()
        await expect(moderation).toBeInViewport({ratio:1})
        await page.keyboard.press('Escape')
        await checkShortcut(page,opener(page))
      })
    }

    test('withdrawal preserves another focused search result', async ({page}) => {
      await focusTickets(page,false)
      await page.keyboard.press('/')
      await search(page).fill('bot')
      const dialog = page.getByRole('dialog')
      const permissions = dialog.getByRole('button',{name:'Permissions'})
      await permissions.focus()
      await notifyWithdrawal(page)
      await expect(dialog.getByRole('button',{name:'Bot Management'})).toHaveCount(0)
      await expect(permissions).toBeFocused()
      await expect(permissions).toHaveAttribute('data-active','true')
    })

    for (const origin of ['notice','Recheck access','Discard bot draft','moved focus']) {
      test('automatic restoration from ' + origin, async ({page}) => {
        await focusTickets(page)
        await notifyWithdrawal(page)
        await expect(notice(page)).toBeFocused()
        await expect(button(page,'Recheck access')).toBeEnabled()
        const project = page.getByTitle('Switch project',{exact:true})
        if (origin === 'notice') {
          await restoreManagement(page)
        } else {
          const control = button(page,origin === 'moved focus' ? 'Recheck access' : origin)
          await control.focus()
          await expect(control).toBeFocused()
          await holdRead(page,'bot.json')
          await restoreManagement(page)
          await expect(control).toBeDisabled()
          if (origin === 'moved focus') {
            await project.focus()
            await expect(project).toBeFocused()
          }
          await releaseRead(page)
        }
        await expect(notice(page)).toHaveCount(0)
        await checkShortcut(page,origin === 'moved focus' ? project : opener(page))
        await checkDraft(page)
      })
    }

    test('delayed background check keeps access withdrawn', async ({page}) => {
      await focusTickets(page)
      await notifyWithdrawal(page)
      const recheck = button(page,'Recheck access')
      await expect(recheck).toBeEnabled()
      await recheck.focus()
      await expect(recheck).toBeFocused()
      await holdRead(page,'permissions.json',true)
      await expect(recheck).toBeDisabled()
      await releaseRead(page)
      await expect(recheck).toBeEnabled()
      await expect(notice(page)).toContainText('Your draft stays in this tab')
      await checkShortcut(page,notice(page))
      await restoreManagement(page)
      await expect(notice(page)).toHaveCount(0)
      await checkDraft(page)
    })

    for (const draft of [false,true]) {
      const scenario = draft ? 'with a draft' : 'without a draft'
      test('Escape after withdrawal while searching from a switch ' + scenario, async ({page}) => {
        await focusTickets(page,draft)
        await page.keyboard.press('/')
        await expect(search(page)).toBeFocused()
        await search(page).fill('Bot Management')
        const result = page.getByRole('dialog').getByRole('button',{name:'Bot Management'})
        await expect(result).toBeVisible()
        await notifyWithdrawal(page)
        await expect(result).toHaveCount(0)
        await expect(page.locator('.bot-management')).toHaveCount(0)
        if (draft) await expect(notice(page)).toContainText('Your draft stays in this tab')
        else await expect(notice(page)).toHaveCount(0)
        await expect(search(page)).toBeFocused()
        await page.keyboard.press('Escape')
        await expect(search(page)).toHaveCount(0)
        await checkShortcut(page,draft ? notice(page) : opener(page))
        const footer = page.locator('footer.designer-foot')
        await expect(footer.getByRole('status')).toBeInViewport({ratio:1})
        expect(await footer.evaluate(el => el.innerText.includes('Schema v1'))).toBe(width === 1350)
        // The restored editor must leave room for every action label, even at 320px.
        const actions = page.locator('.design-view .heading button')
        await expect(actions.first()).toBeVisible()
        expect(await actions.evaluateAll(items => items.filter(item => item.scrollWidth > item.clientWidth)
          .map(item => item.textContent))).toEqual([])
        if (draft) {
          await restoreManagement(page)
          await expect(notice(page)).toHaveCount(0)
          await checkDraft(page)
        } else {
          expect(await page.evaluate(() => (window as any).host.writes)).toEqual([])
        }
      })
    }
  })
}
