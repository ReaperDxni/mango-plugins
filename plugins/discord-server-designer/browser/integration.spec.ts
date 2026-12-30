import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const guild = '123456789012345678'
const capture = {
  version: 1,
  kind: 'discord-observation',
  guildId: guild,
  name: 'Example',
  capturedAt: '2026-01-01T10:20:30.000Z',
  approximateMembers: 42,
  state: {
    guild: 'offline-guild',
    bot: 'offline-bot',
    channels: [],
    roles: [{ id: '123456789012345671', name: 'Member', managed: false }],
  },
}
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => {
    throw error
  })
  await page.goto('/')
  await expect(page.getByText('Saved locally')).toBeVisible()
})
async function mount(page: Page) {
  await page.evaluate(
    async ({ code, capture }) => {
      const vue = await import('/node_modules/.vite/deps/vue.js')
      const plugin = await import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))
      const host = ((window as any).bridge = {
        commands: {},
        threads: {},
        docs: {},
        options: {},
        root: '/project',
        opened: [],
        capture,
      })
      const noop = { register() {} }
      let tab
      plugin.activate({
        vue,
        commands: noop,
        onBeforeClose() {},
        chat: {
          slashCommands: {
            register(c) {
              host.commands[c.name] = c
            },
          },
          onTurnEnd(fn) {
            host.finish = fn
          },
          create({ projectPath }) {
            const id = crypto.randomUUID()
            return (host.threads[id] = { id, projectPath, messages: [] })
          },
          async send(id, text) {
            host.latest = id
            host.prompt = text
          },
          get(id) {
            return host.threads[id]
          },
          show(id) {
            host.shown = id
          },
        },
        files: {
          list: async () => [],
          read: async (path) => {
            if (path === '/project/observations/latest.observation.json') return JSON.stringify(host.capture)
            throw Error()
          },
        },
        workspace: { activeProject: () => host.root, openBrowser: (url) => host.opened.push(url) },
        storage: { get: (k) => host.options[k], set: (k, v) => (host.options[k] = v) },
        data: {
          list: async () => Object.values(host.docs),
          write: async ([op]) => [
            (host.docs[op.id] = { rev: op.expectedRev + 1, data: structuredClone(op.data) }),
          ],
        },
        ui: {
          tabs: {
            register(t) {
              tab = t
            },
            open() {
              host.shown = 'designer'
            },
          },
          navItems: noop,
          toast(t) {
            host.toast = t
          },
        },
      })
      // A Mango tab supplies a constrained content area even after remount.
      const tabRoot = document.createElement('main')
      tabRoot.style.height = '100dvh'
      document.body.replaceChildren(tabRoot)
      host.mount = () => {
        host.app?.unmount()
        host.app = vue.createApp(tab.view.component, { ctx: { projectPath: host.root } })
        host.app.mount('main')
      }
      host.mount()
      host.respond = (actions, nonce) => {
        const request = nonce ?? JSON.parse(host.prompt.match(/"request":("[^"]+")/)[1])
        const text = '\x60\x60\x60discord-design\n' + JSON.stringify({ request, actions }) + '\n\x60\x60\x60'
        host.threads[host.latest].messages.push({
          role: 'agent',
          outcome: 'done',
          parts: [
            { type: 'thinking', text: 'unused' },
            { type: 'text', text },
          ],
        })
        host.finish(host.latest, true)
      }
    },
    { code: await readFile('main.js', 'utf8'), capture },
  )
  await expect(button(page, 'Mango chat')).toBeVisible()
}
test('German labels, German starter and suggestions, language persistence and stable entered names', async ({
  page,
}) => {
  await page.getByLabel('Language', { exact: true }).selectOption('de')
  await expect(page.getByText('Serverstruktur', { exact: true })).toBeVisible()
  await expect(page.locator('.canvas')).toContainText('general')
  await button(page, 'Kanal hinzufügen').click()
  const d = page.getByRole('dialog')
  await d.getByRole('button', { name: /gewinnspiele/ }).click()
  await d.getByLabel('Kanalstil').selectOption('Custom')
  await d.getByLabel('Namensmuster').fill('{icon} · {name}')
  await d.getByLabel('Schreibweise').selectOption('UPPER CASE')
  await button(page, 'Kanal erstellen').click()
  await expect(page.locator('.canvas')).toContainText('🎁 · GEWINNSPIELE')
  await expect(page.getByText('Lokal gespeichert')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Sprache', { exact: true })).toHaveValue('de')
  await button(page, 'Vorlagen').click()
  await expect(d).toContainText('willkommen')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 320, height: 680 })
  await button(page, 'Serverstile').click()
  await expect(d).toContainText('Stil anwenden')
  expect(await d.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  await page.keyboard.press('Escape')
  await page.getByLabel('Sprache', { exact: true }).selectOption('en')
  await expect(page.locator('.canvas')).toContainText('🎁 · GEWINNSPIELE')
})
test('real built plugin opens a dedicated chat, validates a design response and applies art plus channels in one undo', async ({
  page,
}) => {
  await mount(page)
  const d = page.getByRole('dialog')
  await button(page, 'Mango chat').click()
  await d.getByLabel('What should Mango design?').fill('Support and a fox banner')
  await d.getByLabel(/Share server/).check()
  await button(page, 'Send to Mango').click()
  const prompt = await page.evaluate(() => (window as any).bridge.prompt)
  expect(prompt).toContain('Support and a fox banner')
  expect(prompt).toContain('Orbit Community')
  expect(prompt).not.toContain('A place for everyone')
  await page.evaluate(() =>
    (window as any).bridge.respond([
      { op: 'category', name: 'Support' },
      { op: 'channels', type: 'text', category: 'Support', names: ['help-me', 'reports'] },
      {
        op: 'art',
        scene: 'orbit',
        target: 'both',
        sky: '#17364e',
        accent: '#feb531',
        glow: '#ee8877',
        layers: [
          {
            fill: '#ffde88',
            points: [
              [10, 10],
              [90, 10],
              [50, 80],
            ],
          },
        ],
      },
    ]),
  )
  await expect(d).toContainText('help-me')
  await expect(d.locator('.concept-display img')).toHaveCount(2)
  await expect(page.locator('.canvas')).not.toContainText('help-me')
  await button(page, 'Apply to draft').click()
  await expect(page.locator('.canvas')).toContainText('help-me')
  await expect(page.locator('.server-card img')).toHaveCount(2)
  await page.getByTitle('Undo').click()
  await expect(page.locator('.server-card img')).toHaveCount(0)
  await expect(page.locator('.canvas')).not.toContainText('help-me')
})
test('slash replies are scoped to one thread, rejected on mismatched request or changed draft', async ({
  page,
}) => {
  await mount(page)
  async function slash() {
    return page.evaluate(() => {
      const h = (window as any).bridge
      h.threads.t = { id: 't', projectPath: h.root, messages: [] }
      h.latest = 't'
      h.prompt = h.commands.discord.run({ projectPath: h.root, threadId: 't', args: 'Erstelle einen Kanal' })
      h.finish('other', true)
      return h.prompt
    })
  }
  expect(await slash()).not.toContain('Orbit Community')
  await page.evaluate(() => (window as any).bridge.respond([{ op: 'category', name: 'Ignored' }], 'wrong'))
  await expect(page.getByRole('dialog')).toContainText('did not return a valid design')
  await button(page, 'Back to request').click()
  await page.keyboard.press('Escape')
  await slash()
  await page.getByLabel('Channel name', { exact: true }).fill('edited')
  await page.getByLabel('Channel name', { exact: true }).press('Enter')
  await page.evaluate(() => (window as any).bridge.respond([{ op: 'category', name: 'Stale' }]))
  await expect(page.getByRole('dialog')).toContainText('draft changed')
  await expect(button(page, 'Apply to draft')).toHaveCount(0)
  await expect(page.locator('.canvas')).toContainText('edited')
})
test('automatic application requires an explicit request and an unchanged project', async ({ page }) => {
  await mount(page)
  await button(page, 'Mango chat').click()
  await button(page, 'Support area').click()
  await page.getByLabel(/automatically/).check()
  await button(page, 'Send to Mango').click()
  await page.evaluate(() => (window as any).bridge.respond([{ op: 'category', name: 'Support' }]))
  await expect(page.locator('.canvas')).toContainText('Support')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByTitle('Undo').click()
  await expect(page.locator('.canvas')).not.toContainText('Support')
})
test('linking by channel URL scopes discovery, opens the official bot invite and blocks wrong captures', async ({
  page,
}) => {
  await mount(page)
  const d = page.getByRole('dialog')
  await button(page, 'Link Discord').click()
  const input = d.getByLabel('Discord channel link or server ID')
  await input.fill('https://discord.com.example/channels/' + guild)
  await expect(button(page, 'Link server')).toBeDisabled()
  await input.fill('https://discord.com/channels/' + guild + '/123456789012345671')
  await button(page, 'Link server ' + guild).click()
  await button(page, 'Open in Discord').click()
  await d.locator('summary').click()
  await d.getByLabel('Application ID').fill('123456789012345670')
  await button(page, 'Invite a bot').click()
  const opened = await page.evaluate(() => (window as any).bridge.opened)
  expect(opened[0]).toBe('https://discord.com/channels/' + guild)
  expect(new URL(opened[1]).searchParams.get('guild_id')).toBe(guild)
  await d.getByLabel('Server capture').setInputFiles({
    name: 'foreign.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...capture, guildId: '123456789012345672' })),
  })
  await expect(d).toContainText('belongs to another server')
  await button(page, 'Latest from project').click()
  await expect(page.locator('.comparison')).toContainText('Example')
  await button(page, 'Link Discord').click()
  await button(page, 'Unlink').click()
  await expect(input).toHaveValue('')
})
test('linking from an observation is explicit and persists per designer project', async ({ page }) => {
  const d = page.getByRole('dialog')
  await button(page, 'Link Discord').click()
  await d.getByLabel('Server capture').setInputFiles({
    name: 'sample.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(capture)),
  })
  await button(page, 'Link and compare').click()
  await expect(page.locator('.comparison')).toContainText('Example')
  await page.reload()
  await button(page, 'Link Discord').click()
  await expect(d).toContainText(guild)
  await page.keyboard.press('Escape')
  await page.getByTitle('New project').click()
  await d.getByLabel('Project name').fill('Fresh')
  await button(page, 'Create project').click()
  await button(page, 'Link Discord').click()
  await expect(d).not.toContainText(guild)
})
test('a linked comparison exports just the reviewed role for the separate operator', async ({ page }) => {
  await button(page, 'Link Discord').click()
  await page.getByLabel('Server capture').setInputFiles({
    name: 'sample.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(capture)),
  })
  await button(page, 'Link and compare').click()
  await button(page, 'Link Member').click()
  await button(page, 'Show comparison').click()
  await button(page, 'Find a task').click()
  const search = page.getByLabel('Search tasks, channels and roles')
  await search.fill('Member')
  await search.press('Enter')
  const target = page.getByLabel('Role name', { exact: true })
  await expect(target).toHaveValue('Member')
  await target.fill('Visitors')
  await target.blur()
  await button(page, 'Compare server').click()
  await page.locator('.comparison summary').filter({ hasText: 'Visitors' }).click()
  const pending = page.waitForEvent('download')
  await button(page, 'Export for operator').click()
  const result = await pending
  expect(result.suggestedFilename()).toBe('discord-review.json')
  const doc = JSON.parse(await readFile(await result.path(), 'utf8'))
  expect(doc).toMatchObject({
    kind: 'discord-review',
    guildId: guild,
    layout: { roles: [{ name: 'Visitors' }], categories: [] },
    bindings: { guildId: guild, links: [{ discordId: capture.state.roles[0].id, resourceId: doc.resource }] },
  })
  expect(doc.layout.roles[0].id).toBe(doc.resource)
})

test('a chat reply arrives while the designer is closed, with the original project restored', async ({
  page,
}) => {
  await mount(page)
  await page.getByLabel('Language', { exact: true }).selectOption('de')
  await button(page, 'Mango-Chat').click()
  await button(page, 'Supportbereich').click()
  await button(page, 'An Mango senden').click()
  await page.evaluate(() => {
    const host = (window as any).bridge
    host.app.unmount()
    host.app = null
    host.respond([
      { op: 'category', name: 'Support' },
      { op: 'channels', category: 'Support', type: 'text', names: ['anfragen'] },
    ])
    if (host.shown !== 'designer') throw Error('Designer was not reopened')
    host.mount()
  })
  await expect(page.getByRole('dialog')).toContainText('anfragen')
  await button(page, 'In Entwurf übernehmen').click()
  await expect(page.locator('.canvas')).toContainText('anfragen')
  await page.setViewportSize({ width: 320, height: 680 })
  await expect(page.locator('.toolbar .file-action:visible')).toHaveCount(0)
  await expect(button(page, 'Discord verknüpfen')).toBeInViewport()
  await expect(button(page, 'Mango-Chat')).toBeInViewport()
})
