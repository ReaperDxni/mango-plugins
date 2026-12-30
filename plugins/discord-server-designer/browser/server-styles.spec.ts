import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function start(page: Page) {
  page.on('pageerror', (error) => {
    throw error
  })
  await page.goto('/')
  await expect(page.getByText('Saved locally')).toBeVisible()
}
async function library(page: Page) {
  await button(page, 'Server styles').click()
  await button(page, 'Save or import').click()
  await expect(button(page, 'Save style')).toBeEnabled()
}
test.beforeEach(async ({ page }) => start(page))
test('select categories, compare names, restyle and undo the entire change', async ({ page }) => {
  const d = page.getByRole('dialog')
  const tree = d.getByRole('region', { name: 'Server style preview' })
  const canvas = page.locator('.canvas')
  await button(page, 'Server styles').click()
  await expect(d.locator('.style-cards [aria-pressed]')).toHaveCount(11)
  await button(page, 'Index style').click()
  await button(page, 'None').click()
  await expect(button(page, 'Apply style')).toBeDisabled()
  await d.getByLabel('Include Community').check()
  await expect(tree).toContainText('02 / COMMUNITY')
  await expect(tree).toContainText('01 ﹒ general')
  await expect(tree).not.toContainText('01 ﹒ welcome')
  await expect(canvas).not.toContainText('01 ﹒ general')
  await button(page, 'Before').click()
  await expect(tree).not.toContainText('01 ﹒ general')
  await button(page, 'After').click()
  await expect(d).toContainText('1 category · 4 channels')
  await button(page, 'Apply style').click()
  await expect(canvas).toContainText('02 / COMMUNITY')
  await expect(canvas).toContainText('01 ﹒ general')
  await page.getByTitle('Undo').click()
  await expect(canvas).not.toContainText('02 / COMMUNITY')
  await expect(canvas).not.toContainText('01 ﹒ general')
  await page.locator('.group-title .rowname').filter({ hasText: 'Community' }).click()
  await page.getByRole('button', { name: /Format category name/ }).click()
  await expect(d.getByLabel('Channel names', { exact: true })).not.toBeChecked()
  await expect(d).toContainText('1 category · 0 channels')
  await button(page, 'Garden style').click()
  await button(page, 'Apply style').click()
  await expect(canvas).toContainText('❀ Community ❀')
  await expect(canvas).not.toContainText('ꕤ・general')
})
test('saved patterns survive reload, travel across local projects and populate both channel editors', async ({
  page,
}) => {
  await library(page)
  const d = page.getByRole('dialog')
  await d.getByLabel('Style name').fill('Nacht')
  await d.getByLabel('Channel pattern').fill('{n}・{icon}・{name}')
  await d.getByLabel('Channel letter case').selectOption('UPPER CASE')
  await button(page, 'Save style').click()
  await expect(d).toContainText('Saved “Nacht”')
  await button(page, 'Save style').click()
  await expect(d).toContainText('already saved')
  await page.reload()
  await page.getByTitle('New project').click()
  await d.getByLabel('Project name').fill('Workshop')
  await d.getByLabel('Starter template').selectOption('Minimal')
  await button(page, 'Create project').click()
  await button(page, 'Add channel').click()
  await d.getByLabel('Name', { exact: true }).fill('hilfe')
  await d.getByLabel('Saved format').selectOption('0')
  await expect(d.locator('.name-result')).toContainText('03・🎫・HILFE')
  await button(page, 'Create channel').click()
  await expect(page.locator('.canvas')).toContainText('03・🎫・HILFE')
  await button(page, 'Channel designs').click()
  await d.getByLabel('Saved format').selectOption('0')
  await expect(d.getByLabel('Name pattern')).toHaveValue('{n}・{icon}・{name}')
  await page.keyboard.press('Escape')
  await library(page)
  await button(page, 'Use Nacht').click()
  await expect(d.getByLabel('Style name')).toHaveValue('Nacht')
  await button(page, 'Remove Nacht').click()
  await button(page, 'Cancel').click()
  await button(page, 'Remove Nacht').click()
  await button(page, 'Confirm removal of Nacht').click()
  await expect(button(page, 'Use Nacht')).toHaveCount(0)
  await page.reload()
  await library(page)
  await expect(button(page, 'Use Nacht')).toHaveCount(0)
})
test('style files contain formatting only, preview safely and reject duplicates, bad UTF-8 and unexpected data', async ({
  page,
}) => {
  await library(page)
  const d = page.getByRole('dialog')
  await d.getByLabel('Style name').fill('Wald')
  await d.getByLabel('Channel pattern').fill('❀ {name}')
  const pending = page.waitForEvent('download')
  await button(page, 'Export style').click()
  const download = await pending
  const source = await readFile(await download.path(), 'utf8')
  expect(JSON.parse(source)).toEqual({
    version: 1,
    name: 'Wald',
    categoryPattern: '━━ {name} ━━',
    categoryCase: 'UPPER CASE',
    channelPattern: '❀ {name}',
    channelCase: 'Original',
  })
  await button(page, 'Presets').click()
  await button(page, 'Plain style').click()
  await button(page, 'Save or import').click()
  const upload = async (buffer: Buffer) =>
    d.locator('input[type=file]').setInputFiles({ name: 'style.json', mimeType: 'application/json', buffer })
  for (const value of [
    Buffer.from('{"name":"bad",' + source.slice(1)),
    Buffer.from('{"roles":[], ' + source.slice(1)),
    Buffer.from([255]),
    Buffer.alloc(8193),
  ]) {
    await upload(value)
    await expect(d.getByRole('alert')).toBeVisible()
    await expect(d.getByLabel('Style name')).toHaveValue('Plain')
  }
  await upload(Buffer.from(source))
  await expect(d.getByLabel('Style name')).toHaveValue('Wald')
  await expect(d).toContainText('❀ general')
  await expect(page.locator('.canvas')).not.toContainText('❀ general')
  await expect(button(page, 'Use Wald')).toHaveCount(0)
  await d.getByLabel('Channel pattern').fill('{icon}{icon}')
  await expect(button(page, 'Apply style')).toBeDisabled()
  await expect(button(page, 'Save style')).toBeDisabled()
  await d.getByLabel('Channel pattern').fill('X'.repeat(94) + '{name}')
  await expect(button(page, 'Apply style')).toBeDisabled()
  await expect(d).toContainText('100 characters')
})
test('concurrent library edits detect a conflict and keep the draft during refresh', async ({
  page,
  context,
}) => {
  await library(page)
  const other = await context.newPage()
  await start(other)
  await library(other)
  await other.getByLabel('Style name').fill('West')
  await page.getByLabel('Style name').fill('East')
  await button(page, 'Save style').click()
  await expect(button(page, 'Use East')).toBeVisible()
  await button(other, 'Save style').click()
  await expect(button(other, 'Reload library')).toBeVisible()
  await expect(button(other, 'Save style')).toBeDisabled()
  await button(other, 'Reload library').click()
  await expect(button(other, 'Use East')).toBeVisible()
  await expect(other.getByLabel('Style name')).toHaveValue('West')
  await button(other, 'Save style').click()
  await expect(button(other, 'Use West')).toBeVisible()
  await expect(button(other, 'Use East')).toBeVisible()
})
test('search, narrow screens and long previews keep the choices and actions reachable', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 })
  await button(page, 'Menu').click()
  await page.keyboard.type('stilvorlagen')
  await page.keyboard.press('Enter')
  const d = page.getByRole('dialog', { name: 'Server styles' })
  await expect(d).toBeVisible()
  const fits = async () => expect(await d.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  await fits()
  await button(page, 'Orbit style').click()
  await button(page, 'Save or import').click()
  await d.getByLabel('Style name').fill('M'.repeat(48))
  await button(page, 'Save style').click()
  await expect(d).toContainText('for all projects')
  await fits()
  await d.getByLabel('Include Staff').uncheck()
  await button(page, 'Apply style').click()
  await expect(page.locator('.canvas')).toContainText('◉ Community ⸱ 👥')
  await expect(page.locator('.canvas')).not.toContainText('◉ Staff')
})

test('unreadable saved data prevents writes without blocking presets or changing the stored source', async ({
  page,
}) => {
  const bogus = '[{"version":2,"name":"Future"}]'
  await page.evaluate(
    (source) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('discord-server-designer')
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction('styles', 'readwrite')
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onabort = () => reject(tx.error)
          tx.objectStore('styles').put({ source, revision: 1 }, 'library')
        }
      }),
    bogus,
  )
  await button(page, 'Server styles').click()
  await button(page, 'Save or import').click()
  await expect(page.getByRole('dialog')).toContainText('Could not read the library')
  await expect(button(page, 'Save style')).toBeDisabled()
  await button(page, 'Reload library').click()
  await expect(button(page, 'Save style')).toBeDisabled()
  await button(page, 'Presets').click()
  await button(page, 'Garden style').click()
  await button(page, 'Apply style').click()
  await expect(page.locator('.canvas')).toContainText('ꕤ・general')
  await page.reload()
  await button(page, 'Server styles').click()
  await button(page, 'Save or import').click()
  await expect(page.getByRole('dialog')).toContainText('Could not read the library')
})

test('upgrading a v2 database retains projects and checkpoints', async ({ browser, baseURL }) => {
  const tab = await browser.newPage({ baseURL })
  try {
    await tab.route('**/v2-test', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<p>Preview upgrade</p>' }),
    )
    await tab.goto('/v2-test')
    await tab.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const open = indexedDB.open('discord-server-designer', 2)
          open.onupgradeneeded = () => {
            const db = open.result
            const config = {
              version: 1,
              server: { name: 'Older project', description: '' },
              roles: [],
              categories: [],
            }
            const project = { id: 'old', name: 'Older project', config }
            db.createObjectStore('projects').add({ project, revision: 1 }, project.id)
            const points = db.createObjectStore('checkpoints', { keyPath: 'id' })
            points.createIndex('project', 'projectId')
            points.add({ id: 'marker', projectId: project.id })
          }
          open.onsuccess = () => {
            open.result.close()
            resolve()
          }
          open.onerror = () => reject(open.error)
        }),
    )
    await tab.goto('/')
    await expect(tab.getByTitle('Switch project')).toContainText('Older project')
    await library(tab)
    await button(tab, 'Save style').click()
    await expect(button(tab, 'Use Framed')).toBeVisible()
    expect(
      await tab.evaluate(
        () =>
          new Promise((resolve, reject) => {
            const open = indexedDB.open('discord-server-designer')
            open.onsuccess = () => {
              const db = open.result
              const read = db
                .transaction('checkpoints')
                .objectStore('checkpoints')
                .index('project')
                .get('old')
              read.onsuccess = () => {
                db.close()
                resolve(read.result)
              }
              read.onerror = () => reject(read.error)
            }
          }),
      ),
    ).toEqual({ id: 'marker', projectId: 'old' })
  } finally {
    await tab.context().close()
  }
})
