import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => {
    throw error
  })
  await page.goto('/')
  await expect(page.getByText('Saved locally')).toBeVisible()
})

test('setup export reviews changes and keeps the original server intact', async ({ page }) => {
  const dialog = page.getByRole('dialog')
  await page.getByTitle('Export configuration').click()
  const original = JSON.parse(await dialog.getByLabel('Export preview').inputValue())
  await button(page, 'Prepare CC copy').click()
  await expect(dialog).toContainText('Announcement becomes a text channel')
  await expect(dialog).toContainText('Channel topic omitted')
  await expect(button(page, 'Download setup copy')).toHaveCount(0)
  await dialog.getByRole('checkbox').check()
  const pending = page.waitForEvent('download')
  await button(page, 'Download setup copy').click()
  const file = await pending
  expect(file.suggestedFilename()).toBe('discord-cc-setup.json')
  const expected = structuredClone(original)
  expected.categories[0].channels[2].type = 'text'
  delete expected.categories[1].channels[0].topic
  expect(JSON.parse(await readFile(await file.path(), 'utf8'))).toEqual(expected)
  await dialog.getByRole('combobox', { name: 'Format', exact: true }).selectOption('complete')
  expect(JSON.parse(await dialog.getByLabel('Export preview').inputValue())).toEqual(original)
  await dialog.getByRole('combobox', { name: 'Format', exact: true }).selectOption('setup')
  await expect(dialog.getByRole('checkbox')).not.toBeChecked()
  await page.keyboard.press('Escape')
  await expect(page.getByTitle('Undo')).toBeDisabled()
  await page.reload()
  await page.getByTitle('Export configuration').click()
  expect(JSON.parse(await dialog.getByLabel('Export preview').inputValue())).toEqual(original)
})

test('invalid and changed names revoke approval in a narrow tab, suggestions can be reset', async ({
  page,
}) => {
  const dialog = page.getByRole('dialog')
  await button(page, 'Setups').click()
  await dialog.getByLabel('Project name').fill('Nachtwache')
  await button(page, 'Create project').click()
  await page.setViewportSize({ width: 320, height: 680 })
  await button(page, 'Menu').click()
  await page.getByLabel('Search tasks, channels and roles').fill('Einrichtungskopie')
  await page.keyboard.press('Enter')
  await expect(dialog).toHaveAccessibleName('CC setup copy')
  const name = dialog.getByLabel(/Setup name for .*welcome/)
  await expect(name).toHaveValue('welcome')
  const consent = dialog.getByRole('checkbox')
  await consent.check()
  await name.fill('rules')
  await expect(dialog).toContainText('Name already used')
  await expect(button(page, 'Copy JSON')).toHaveCount(0)
  await name.fill('willkommen')
  await expect(consent).not.toBeChecked()
  await consent.check()
  await dialog.getByText('Preview setup JSON').click()
  const json = async () => JSON.parse(await dialog.getByLabel('Export preview').inputValue())
  expect((await json()).categories[0].channels[0].name).toBe('willkommen')
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  await button(page, 'Reset names').click()
  await expect(consent).not.toBeChecked()
  await expect(name).toHaveValue('welcome')
  await expect(button(page, 'Download setup copy')).toHaveCount(0)
})

test('age restrictions block CC copies and open the correct original item for editing', async ({ page }) => {
  await page.getByLabel('Age-restricted channel').check()
  await page.getByTitle('Validate configuration').click()
  await button(page, 'Prepare CC copy').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('age restriction')
  await expect(dialog).not.toContainText('Download setup copy')
  await expect(dialog).not.toContainText('Copy JSON')
  await button(page, 'Edit').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByLabel('Channel name')).toHaveValue('general')
  await expect(page.getByLabel('Age-restricted channel')).toBeChecked()
})
