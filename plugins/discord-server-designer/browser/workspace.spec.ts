import { test, expect, type Page } from '@playwright/test'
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
        workspace: { activeProject: () => host.root, openFile: (path) => (host.opened = path) },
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
            if (!Object.hasOwn(host.files, path)) throw Error('Missing')
            return host.files[path]
          },
          async write(path, value) {
            host.writes.push(path)
            host.files[path] = value
            host.change(host.root)
          },
        },
        data: {
          async list() {
            return structuredClone(Object.values(host.docs))
          },
          async write([op]) {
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
