import { Client, Events, GatewayIntentBits, REST } from 'discord.js'
import { createInterface } from 'node:readline/promises'
import { mkdir, readFile, writeFile, rename, lstat } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { resolve, join } from 'node:path'
import { readReadinessSource } from './observe.ts'
import { unpackReview } from '../../plugins/discord-server-designer/src/reviewPackage.ts'
import { preview, reviewOne } from './operator.mjs'

const [command, guild, layout, bindings, resource, ...extra] = process.argv.slice(2)
const packet =
  (command === 'preview' || command === 'review') &&
  !!layout &&
  bindings === undefined &&
  resource === undefined
const token = process.env.DISCORD_BOT_TOKEN
const state = resolve(process.env.DESIGNER_STATE_DIR || 'state')
const usage =
  'Use capture or watch with an approved guild ID. For preview or review also supply a review package or layout, bindings and one draft ID.'
const stamp = () => Date.now() + '-' + randomUUID()
async function save(name, value) {
  await writeFile(join(state, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
}
async function run() {
  if (
    !['watch', 'capture', 'preview', 'review'].includes(command) ||
    extra.length ||
    (['preview', 'review'].includes(command) ? !packet && (!layout || !bindings || !resource) : !!layout) ||
    !/^[1-9]\d{16,19}$/.test(guild) ||
    guild !== process.env.DISCORD_GUILD_ID ||
    !token?.trim()
  ) {
    console.error(usage)
    process.exitCode = 2
    return
  }
  process.umask(0o077)
  await mkdir(state, { mode: 0o700, recursive: true })
  const dir = await lstat(state)
  if (!dir.isDirectory() || (process.platform !== 'win32' && dir.mode & 0o077)) throw Error()
  const rest = new REST({ version: '10', retries: 0, rejectOnRateLimit: () => true }).setToken(token)
  const read = () => readReadinessSource(rest, guild)
  const files = async () =>
    packet
      ? unpackReview(await readFile(layout, 'utf8'), guild)
      : {
          layout: await readFile(layout, 'utf8'),
          bindings: await readFile(bindings, 'utf8'),
          guild,
          resource,
        }
  if (command === 'capture') {
    const name = stamp() + '.observation.json'
    await save(name, (await read()).observation)
    console.log('Saved', name)
    return
  }
  if (command === 'watch') {
    const client = new Client({ intents: [GatewayIntentBits.Guilds] })
    let writing = false,
      dirty = false,
      timer
    async function refresh() {
      if (writing) {
        dirty = true
        return
      }
      writing = true
      try {
        const file = stamp() + '.tmp'
        await save(file, (await read()).observation)
        await rename(join(state, file), join(state, 'latest.observation.json'))
        console.log(new Date().toISOString(), 'Capture refreshed')
      } catch {
        console.error('Read failed. Previous capture retained.')
      } finally {
        writing = false
        if (dirty) {
          dirty = false
          schedule()
        }
      }
    }
    function schedule() {
      timer ??= setTimeout(() => {
        timer = undefined
        void refresh()
      }, 15000)
    }
    for (const event of [
      Events.ChannelCreate,
      Events.ChannelUpdate,
      Events.ChannelDelete,
      Events.GuildRoleCreate,
      Events.GuildRoleUpdate,
      Events.GuildRoleDelete,
    ])
      client.on(event, (item) => {
        if (item.guild?.id === guild) schedule()
      })
    client.on(Events.ClientReady, () => void refresh())
    client.on(Events.Error, () => console.error('Gateway unavailable'))
    const heartbeat = setInterval(() => void refresh(), 300000)
    for (const signal of ['SIGINT', 'SIGTERM'])
      process.once(signal, () => {
        clearInterval(heartbeat)
        clearTimeout(timer)
        void client.destroy()
      })
    try {
      await client.login(token)
    } catch {
      clearInterval(heartbeat)
      await client.destroy()
      throw Error()
    }
    return
  }
  function display(plan) {
    console.log(JSON.stringify(plan, null, 2).replace(/[\p{Cf}\u2028\u2029]/gu, '�'))
  }
  if (command === 'preview') return display(preview(await files(), await read()))
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error()
  const id = stamp()
  const result = await reviewOne({
    read,
    files,
    async confirm(plan) {
      display(plan)
      const phrase = 'UPDATE ' + guild + ' ' + plan.id
      const rl = createInterface({ input: process.stdin, output: process.stdout })
      try {
        return (
          (await rl.question('Confirm one Discord update within two minutes by typing ' + phrase + '\n> ', {
            signal: AbortSignal.timeout(120000),
          })) === phrase
        )
      } finally {
        rl.close()
      }
    },
    async record(status, plan, snapshot) {
      if (snapshot) await save(id + '-' + status + '.observation.json', snapshot)
      await save(id + '-' + status + '.audit.json', { status, plan, time: new Date().toISOString() })
    },
    patch: (route, body) => rest.patch(route, { body, reason: 'Reviewed server design ' + id }),
  })
  console.log(result)
}
run().catch(() => {
  console.error(
    'Operation stopped. Check local configuration, approved bindings, role hierarchy, permissions and latest capture. Inspect the audit files before retrying any update.',
  )
  process.exitCode = 1
})
