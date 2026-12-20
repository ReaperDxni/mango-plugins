import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw err
  })
  await page.goto('/')
  await expect(page.getByText('Saved locally')).toBeVisible()
})
test('creates a project and edits, restores and persists a voice channel', async ({ page: p }) => {
  await p.getByTitle('New project').click()
  await p.getByLabel('Project name').fill('Studio')
  await p.getByLabel('Starter template').selectOption('Empty')
  await button(p, 'Create project').click()
  await button(p, 'Add category').click()
  await p.getByRole('dialog').getByLabel('Name').fill('Meetings')
  await button(p, 'Create category').click()
  await p.getByTitle('Create channel in Meetings').click()
  await p.getByRole('dialog').getByLabel('Name').fill('Lobby')
  await p.getByRole('dialog').getByLabel('Channel type').selectOption('voice')
  await button(p, 'Create channel').click()
  await p.getByLabel('User limit').fill('5')
  await p.getByLabel('User limit').blur()
  await p.getByLabel('Channel name').fill('Standup')
  await p.getByLabel('Channel name').press('Enter')
  await p.getByTitle('Undo').click()
  await expect(p.getByLabel('Channel name')).toHaveValue('Lobby')
  await p.getByTitle('Redo').click()
  await expect(p.getByText('Saved locally')).toBeVisible()
  await p.reload()
  await expect(p.getByLabel('Channel name')).toHaveValue('Standup')
  await expect(p.getByLabel('User limit')).toHaveValue('5')
  await p.getByTitle('Switch project').click()
  await p.getByRole('dialog').getByText('Orbit Community').click()
  await expect(p.getByLabel('Channel name')).toHaveValue('general')
})
test('imports from a file, exports both formats and rejects incompatible conversion', async ({ page: p }) => {
  const data = {
    roles: ['Coach'],
    categories: [{ name: 'Lessons', access: 'private', roles: ['Coach'], text: ['classroom'] }],
  }
  await p.getByTitle('Import configuration').click()
  await p
    .getByLabel('JSON file')
    .setInputFiles({ name: 'old.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) })
  await button(p, 'Import project').click()
  await p.getByTitle('Export configuration').click()
  const preview = p.getByLabel('Export preview')
  const original = JSON.parse(await preview.inputValue())
  await p.getByLabel('Format').selectOption({ label: 'Legacy JSON' })
  expect(JSON.parse(await preview.inputValue())).toEqual(data)
  const pending = p.waitForEvent('download')
  await button(p, 'Download JSON').click()
  const download = await pending
  expect(JSON.parse(await readFile(await download.path(), 'utf8'))).toEqual(data)
  await p.keyboard.press('Escape')
  await p.getByTitle('Edit configuration JSON').click()
  original.categories[0].channels[0].name = 'edited'
  original.categories[0].channels[0].topic = 'description'
  await p.getByLabel('Configuration JSON', { exact: true }).fill(JSON.stringify(original))
  await button(p, 'Validate and apply').click()
  await expect(p.getByLabel('Channel name')).toHaveValue('edited')
  await p.getByTitle('Export configuration').click()
  expect(JSON.parse(await preview.inputValue())).toEqual(original)
  await p.getByLabel('Format').selectOption({ label: 'Legacy JSON' })
  await expect(p.getByText(/Legacy export blocked/)).toBeVisible()
  await expect(button(p, 'Download JSON')).toHaveCount(0)
})
test('input errors, literal markup and confirmed deletion', async ({ page: p }) => {
  await p.getByTitle('Import configuration').click()
  const area = p.getByLabel('Configuration JSON', { exact: true })
  await area.fill('{"version":14}')
  await button(p, 'Import project').click()
  await expect(p.getByRole('alert')).toContainText('version')
  await area.fill(
    JSON.stringify({ roles: [], categories: [{ name: '<img src=x>', access: 'private', text: ['test'] }] }),
  )
  await button(p, 'Import project').click()
  await expect(p.locator('img')).toHaveCount(0)
  await p.getByTitle('Validate configuration').click()
  await expect(p.getByRole('dialog')).toContainText('no roles')
  await p.keyboard.press('Escape')
  await button(p, 'Delete').click()
  await p.keyboard.press('Escape')
  await expect(p.getByLabel('Channel name')).toHaveValue('test')
  await button(p, 'Delete').click()
  await button(p, 'Delete from project').click()
  await expect(p.locator('.row')).toHaveCount(0)
})
test('narrow screens retain access to both panels', async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 790 })
  await p.getByTitle('Show server preview').click()
  await p.locator('.leaf').first().click()
  await expect(p.getByLabel('Channel name')).toHaveValue('welcome')
  await p.getByTitle('Close inspector').click()
  await expect(button(p, 'Add category')).toBeVisible()
})
test('built blob runs with host Vue and saves only to a generated project path', async ({ page: p }) => {
  const code = await readFile('main.js', 'utf8')
  await p.evaluate(async (code) => {
    const vue = await import('/node_modules/.vite/deps/vue.js')
    const plugin = await import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))
    const noop = { register() {} }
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
      storage: { get() {}, set() {} },
      workspace: { activeProject: () => '/active' },
      git: { async refresh() {} },
      files: {
        async list() {
          return []
        },
        async write(path, value) {
          document.title = path + ' ' + JSON.parse(value).server.name
        },
      },
      data: {
        async list() {
          return []
        },
        async write() {
          return [{ rev: 1 }]
        },
      },
    })
    document.body.replaceChildren(document.createElement('main'))
    vue.createApp(tab.view.component, { ctx: { projectPath: '/active' } }).mount('main')
  }, code)
  await p.getByTitle('Export configuration').click()
  await button(p, 'Save to workspace').click()
  await expect(p).toHaveTitle(/^\/active\/server-[a-f0-9-]{36}\.json Orbit Community$/)
})
test('dragging a channel across categories preserves identity and changes its preset', async ({ page: p }) => {
  await p.setViewportSize({ width: 1440, height: 1080 })
  const json = async () => {
    await p.getByTitle('Edit configuration JSON').click()
    const result = JSON.parse(await p.getByLabel('Configuration JSON', { exact: true }).inputValue())
    await p.keyboard.press('Escape')
    return result
  }
  const id = (await json()).categories[1].channels[0].id
  await p
    .locator('.group .row')
    .filter({ hasText: 'general' })
    .dragTo(p.locator('.group-title').filter({ hasText: 'Staff' }))
  expect((await json()).categories.at(-1).channels.at(-1).id).toBe(id)
  await expect(p.locator('.row.selected')).toContainText('Private')
})

test('find tasks, channels and roles from either view without changing the layout', async ({page}) => {
  const search = page.getByLabel('Search tasks, channels and roles')
  await button(page,'Find a task').click()
  await expect(search).toBeFocused()
  await search.fill('Umfrage')
  await search.press('Enter')
  await expect(page.getByRole('heading', {name:'Polls'})).toBeVisible()
  await button(page,'Act as staff').click()
  await expect(page.getByLabel('Question')).toBeVisible()
  await page.getByLabel('Question').press('/')
  await expect(search).toHaveCount(0)
  await button(page,'Find a task').click()
  await search.fill('#welcome')
  await search.press('Enter')
  await expect(page.getByLabel('Channel name')).toHaveValue('welcome')
  await page.getByRole('navigation').getByText('Roles',{exact:true}).press('/')
  await search.fill('Moderator')
  await search.press('Enter')
  await expect(page.getByLabel('Role name')).toHaveValue('Moderator')
  await expect(page.getByTitle('Undo')).toBeDisabled()
})

test('German server comparison searches open Compare server in narrow tabs', async ({page}) => {
  await page.setViewportSize({width:360,height:720})
  const search = page.getByLabel('Search tasks, channels and roles')
  for (const term of ['Serververgleich','Serverabgleich','Serveraufnahme']) {
    await button(page,'Menu').click()
    await search.fill(term)
    await search.press('Enter')
    await expect(button(page,'Try an example')).toBeVisible()
    await button(page,'Menu').click()
    await button(page,'Server design').click()
    await expect(button(page,'Try an example')).toBeHidden()
  }
})

test('the mobile menu reaches channel creation and the category choice sets the destination', async ({page}) => {
  await page.setViewportSize({width:360,height:720})
  await button(page,'Menu').click()
  const search = page.getByLabel('Search tasks, channels and roles')
  await search.fill('Kanal erstellen')
  await search.press('Enter')
  const dialog = page.getByRole('dialog',{name:'Add channel'})
  await dialog.getByLabel('Name').fill('planning')
  await dialog.getByLabel('Category').selectOption({label:'Staff'})
  await button(page,'Create channel').click()
  await expect(page.getByLabel('Channel name')).toHaveValue('planning')
  await expect(page.locator('.row.selected')).toContainText('Private')
})
