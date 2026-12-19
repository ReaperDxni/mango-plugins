// Synced from discord-community/src/index.ts by sync-engine.mjs
import { z } from 'zod'
import { readJson, SetupError, type BotConfig, type Config } from '../core/index.ts'

const key = /^[A-Za-z0-9_-]{1,64}$/
const placeholder = /\{(member|server|channel:[A-Za-z0-9_-]{1,64})\}/g
const unsafe = /[\p{Cs}\p{Cc}\u202a-\u202e\u2066-\u2069]/u
const community = z.strictObject({
  version: z.literal(1),
  verification: z.strictObject({
    rulesChannelId: z.string().regex(key),
    roleId: z.string().regex(key),
  }).optional(),
  welcome: z.strictObject({
    channelId: z.string().regex(key),
    template: z.string().max(2000).refine(value =>
      value.trim() && !unsafe.test(value.replaceAll('\n', '')) && !/[{}]/.test(value.replace(placeholder, '')),
    ),
  }),
})
const sampleName = z.string().trim().min(1).max(80).refine(value => !unsafe.test(value))
const memberJoined = z.strictObject({
  displayName: sampleName,
  bot: z.boolean(),
})

export type Community = z.infer<typeof community>
export type MemberJoined = z.infer<typeof memberJoined>

function validate(input: unknown): Community {
  const result = community.safeParse(input)
  if (result.success) return result.data
  const path = result.error.issues[0]!.path.join('.')
  if (path === 'welcome.template') {
    throw new SetupError('Use 1–2,000 characters and only {member}, {server} or {channel:ID} placeholders.')
  }
  if (path === 'welcome.channelId') throw new SetupError('Select a welcome channel.')
  if (path === 'verification' || path.startsWith('verification.')) {
    throw new SetupError('Select a rules channel and a member role for verification.')
  }
  throw new SetupError('Expected version 1 community settings with welcome and optional verification.')
}

export function parseCommunity(source: string) {
  return validate(readJson(source, 32768, 'Community settings exceed 32 KB.'))
}

export function serializeCommunity(settings: Community) {
  return JSON.stringify(validate(settings), null, 2) + '\n'
}

// Plain preview text only. Never interpret substitutions as new template instructions.
function plain(value: string) {
  return value.replaceAll('@', '＠').replaceAll('<', '＜').replaceAll('>', '＞')
}

function publicChannel(config: Config, id: string) {
  const matches = config.categories.flatMap(category =>
    category.channels.filter(channel => channel.id === id).map(channel => ({ category, channel })))
  if (matches.length !== 1) throw new SetupError('Missing or ambiguous channel reference: ' + id)
  const { category, channel } = matches[0]!
  if (category.access === 'private' || channel.nsfw) {
    throw new SetupError('New members need a public, unrestricted channel. Check ' + id + '.')
  }
  if (channel.type !== 'text' && channel.type !== 'announcement') {
    throw new SetupError('Expected a text or announcement channel. Check ' + id + '.')
  }
  if (unsafe.test(channel.name)) throw new SetupError('Invalid channel name for the preview.')
  return { name: plain(channel.name), restricted: category.access === 'announcements' }
}

export function planWelcome(config: Config, settings: Community, event: MemberJoined, modules?: BotConfig['modules']) {
  const member = memberJoined.safeParse(event)
  if (!member.success) throw new SetupError('Use a display name with 1–80 printable characters.')
  if (modules?.welcome === false) {
    return { status: 'skipped', reason: 'Welcome disabled in bot.json. Offline member join skipped.' } as const
  }
  if (member.data.bot) return { status: 'skipped', reason: 'Bot accounts do not receive a welcome.' } as const
  return previewWelcomeTemplate(config, settings, member.data.displayName)
}

// Editors and catalog previews can review the template without simulating a join.
export function previewWelcomeTemplate(config: Config, settings: Community, displayName: string) {
  const name = sampleName.safeParse(displayName)
  if (!name.success) throw new SetupError('Use a display name with 1–80 printable characters.')
  const { channelId, template } = validate(settings).welcome

  const target = publicChannel(config, channelId)
  const content = plain(template.replace(placeholder, (_, token: string) => {
    if (token === 'member') return name.data
    if (token === 'server') return config.server.name
    return '#' + publicChannel(config, token.slice('channel:'.length)).name
  }))
  if (unsafe.test(content.replaceAll('\n', ''))) throw new SetupError('Invalid characters in welcome preview.')
  if (content.length > 2000) throw new SetupError('Rendered welcome exceeds 2,000 characters. Shorten the template.')
  return {
    status: 'preview', channelId, channelName: target.name, content,
    warning: target.restricted ? 'Posting is restricted here. Check bot access before enabling delivery.' : null,
  } as const
}

const response = z.strictObject({
  accepted: z.boolean(),
  bot: z.boolean(),
  roleIds: z.array(z.string().regex(key)).max(249),
})

export function restrictedRole(config: Config, roleId: string) {
  return config.categories.some(category => category.access !== 'standard' && category.roles.includes(roleId))
}

// Simulate only. The draft knows category presets, not live permissions or guild bindings.
export function planVerification(config: Config, settings: Community, event: z.infer<typeof response>, modules?: BotConfig['modules']) {
  const { verification } = validate(settings)
  if (!verification) return { status: 'disabled' } as const
  const { rulesChannelId, roleId } = verification
  const channel = publicChannel(config, rulesChannelId)
  const roles = config.roles.filter(role => role.id === roleId)
  if (roles.length !== 1) throw new SetupError('Missing or ambiguous verification role. Check the role ID.')
  if (restrictedRole(config, roleId)) {
    throw new SetupError('Choose a role without private access or restricted posting privileges.')
  }
  const member = response.safeParse(event)
  if (!member.success) throw new SetupError('Invalid sample member or confirmation.')
  const { accepted, bot, roleIds } = member.data
  if (new Set(roleIds).size !== roleIds.length || roleIds.some(id => !config.roles.some(role => role.id === id))) {
    throw new SetupError('Use distinct role IDs from the current server draft.')
  }
  if (modules?.verification === false) return { status: 'disabled' } as const
  const target = { rulesChannelId, channelName: channel.name, roleId, roleName: plain(roles[0]!.name) }
  if (bot) return { ...target, status: 'skipped', roleIds } as const
  if (roleIds.includes(roleId)) return { ...target, status: 'already-assigned', roleIds } as const
  if (!accepted) return { ...target, status: 'pending', roleIds } as const
  return { ...target, status: 'assigned' as const, roleIds: [...roleIds, roleId] }
}

export { createActivities, type Event, type Poll } from './activities.ts'
export { createApplications, type Application } from './applications.ts'

// Resolve references from the original template only. Never inspect rendered member text.
export function onboardingChannels(settings: Community) {
  const { welcome, verification } = validate(settings)
  const ids = new Set([welcome.channelId])
  for (const [, token] of welcome.template.matchAll(placeholder)) {
    if (token!.startsWith('channel:')) ids.add(token!.slice('channel:'.length))
  }
  if (verification) ids.add(verification.rulesChannelId)
  return [...ids]
}
