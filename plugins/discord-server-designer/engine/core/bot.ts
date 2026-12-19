// Synced from discord-core/src/bot.ts by sync-engine.mjs
import { z } from 'zod'
import { SetupError } from './errors.ts'
import { id, readJson, type Config } from './schema.ts'

export const botModuleIds = [
  'welcome', 'verification', 'tickets', 'moderation', 'events', 'polls', 'playtesting',
] as const
export type BotModuleId = typeof botModuleIds[number]

const bot = z.strictObject({
  version: z.literal(1),
  modules: z.record(z.enum(botModuleIds), z.boolean()),
})
export type BotConfig = z.infer<typeof bot>

function validateBot(input: unknown): BotConfig {
  const result = bot.safeParse(input)
  if (result.success) return result.data
  const issue = result.error.issues[0]!
  if (issue.path[0] === 'version') throw new SetupError('Expected bot configuration version 1.')
  if (issue.code === 'unrecognized_keys') throw new SetupError('Unknown bot configuration field.')
  if (issue.path[0] === 'modules') {
    const key = botModuleIds.find(id => id === issue.path[1])
    if (key) throw new SetupError('Set modules.' + key + ' to true or false.')
    throw new SetupError('Provide all seven bot modules as boolean switches.')
  }
  throw new SetupError('Expected a version 1 bot configuration with modules.')
}

export function parseBotConfig(text: string): BotConfig {
  return validateBot(readJson(text, 8192, 'Bot configuration exceeds 8192 bytes.'))
}

export function serializeBotConfig(config: BotConfig): string {
  return JSON.stringify(validateBot(config), null, 2) + '\n'
}

const administration = z.strictObject({
  staffRoleIds: z.array(id).min(1).max(249),
  testerRoleId: id.optional(),
})
export type BotAdministration = z.infer<typeof administration>

const optIn = z.object({ botManagement: z.boolean().optional() })
const marker = z.strictObject({
  autoLink: z.literal(true),
  botManagement: z.literal(true),
  administration,
})

export function parseBotMarker(text: string): BotAdministration | undefined {
  const input = readJson(text, 8192, 'Designer marker exceeds 8192 bytes.')
  // Projects without bot management keep their own Designer marker conventions.
  const enabled = optIn.safeParse(input)
  if (!enabled.success) throw new SetupError('Expected a marker object with an optional boolean botManagement flag.')
  if (!enabled.data.botManagement) return undefined

  const result = marker.safeParse(input)
  if (!result.success) {
    throw new SetupError('Bot management requires autoLink true and administration with staffRoleIds and an optional testerRoleId. Check IDs and remove unknown fields.')
  }
  const { staffRoleIds, testerRoleId } = result.data.administration
  const roles = new Set(staffRoleIds)
  if (roles.size !== staffRoleIds.length || (testerRoleId && roles.has(testerRoleId))) {
    throw new SetupError('Use distinct staff and tester role IDs in administration.')
  }
  return result.data.administration
}

export function validateBotRoles(layout: Config, options: BotAdministration) {
  const roles = new Set(layout.roles.map(role => role.id))
  if (options.staffRoleIds.some(id => !roles.has(id))) {
    throw new SetupError('Check administration.staffRoleIds against the roles in config/server.json.')
  }
  if (options.testerRoleId && !roles.has(options.testerRoleId)) {
    throw new SetupError('Check administration.testerRoleId against the roles in config/server.json.')
  }
}
