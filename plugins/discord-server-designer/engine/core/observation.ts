// Synced from discord-core/src/observation.ts by sync-engine.mjs
import { ChannelType, OverwriteType } from 'discord-api-types/v10'
import { z } from 'zod'
import { types, type Snapshot } from './compare.ts'
import { SetupError } from './errors.ts'
import { id, readJson, resource, type Config } from './schema.ts'
import { snapshotByteLimit, validateSnapshot } from './snapshot.ts'
import { planChanges } from './reconcile.ts'

export const snowflake = z.string().regex(/^[1-9][0-9]{16,19}$/)
  .refine(value => value.length < 20 || value <= '18446744073709551615')
const metadata = z.strictObject({
  version: z.literal(1), kind: z.literal('discord-observation'),
  guildId: snowflake, name: resource.name, capturedAt: z.iso.datetime(),
  approximateMembers: z.int().nonnegative().nullable(), state: z.unknown(),
})
export type Observation = Omit<z.infer<typeof metadata>, 'state'> & { state: Snapshot }
const bindings = z.strictObject({
  version: z.literal(1), kind: z.literal('discord-bindings'), guildId: snowflake,
  links: z.array(z.strictObject({ resourceId: id, discordId: snowflake })).max(749),
})
export type Bindings = z.infer<typeof bindings>
export const bindingLimit = 150_000

export function validateObservation(input: unknown): Observation {
  const result = metadata.safeParse(input)
  if (!result.success) throw new SetupError('Expected a version 1 Discord observation.')
  const state = validateSnapshot(result.data.state)
  for (const item of [...state.roles, ...state.channels]) {
    if (item.resourceId || item.id === result.data.guildId || !snowflake.safeParse(item.id).success) {
      throw new SetupError('Invalid Discord resource identity. Keep bindings separate.')
    }
  }
  for (const channel of state.channels) {
    if (!channel.permission_overwrites || channel.permission_overwrites.some(entry =>
      entry.type === OverwriteType.Member && entry.id !== state.bot && !/^member-[1-9]\d*$/.test(entry.id))) {
      throw new SetupError('Expected complete channel rules with anonymous member references.')
    }
  }
  return { ...result.data, state }
}

export function parseObservation(text: string) {
  return validateObservation(readJson(text, snapshotByteLimit, 'Observation exceeds 32 MB.'))
}

export function parseBindings(text: string) {
  const result = bindings.safeParse(readJson(text, bindingLimit, 'Bindings exceed 150 KB.'))
  if (!result.success) throw new SetupError('Expected a version 1 Discord bindings file.')
  return result.data
}

export function inventory(config: Config, observation: Observation) {
  const { roles, channels } = observation.state
  const draft = [
    ...config.roles.map(role => ({ id: role.id, name: role.name, kind: 'role', parent: '' })),
    ...config.categories.flatMap(category => [
      { id: category.id, name: category.name, kind: 'category', parent: '' },
      ...category.channels.map(ch => ({ id: ch.id, name: ch.name, kind: ch.type, parent: category.id })),
    ]),
  ]
  const observed = [
    ...roles.map(role => ({ id: role.id, name: role.name, kind: 'role', parent: '', managed: role.managed })),
    ...channels.map(ch => ({
      id: ch.id, name: ch.name, parent: ch.parent_id ?? '', managed: false,
      kind: ch.type === ChannelType.GuildCategory ? 'category' : Object.keys(types).find(
        key => types[key as keyof typeof types] === ch.type)!,
    })),
  ]
  return { draft, observed }
}

// Names are only a review aid. The caller must explicitly supply each accepted identity.
export function bindObservation(config: Config, source: Observation, selected: Bindings) {
  const observation = validateObservation(source)
  const result = bindings.safeParse(selected)
  if (!result.success || result.data.guildId !== observation.guildId) {
    throw new SetupError('Bindings must belong to this Discord server.')
  }
  const { draft, observed } = inventory(config, observation)
  const keys = new Map<string, string>()
  const used = new Set<string>()
  for (const { resourceId, discordId } of result.data.links) {
    const target = draft.find(item => item.id === resourceId)
    const actual = observed.find(item => item.id === discordId)
    if (!target || !actual || actual.managed || actual.kind !== target.kind || keys.has(discordId) || used.has(resourceId)) {
      throw new SetupError('Review missing, duplicate, managed or incompatible bindings.')
    }
    keys.set(discordId, resourceId)
    used.add(resourceId)
  }
  const state = observation.state
  for (const item of [...state.roles, ...state.channels]) item.resourceId = keys.get(item.id)
  return state
}

export function compareObservation(config: Config, observation: Observation, selected: Bindings) {
  const state = bindObservation(config, observation, selected)
  // Discord sends explicit defaults. Match omitted Designer defaults without hiding a non-default setting.
  const desired = new Map(config.categories.flatMap(c => c.channels.map(ch => [ch.id, ch] as const)))
  for (const channel of state.channels) {
    const draft = channel.resourceId && desired.get(channel.resourceId)
    if (!draft) continue
    const settings = channel.settings ??= {}
    if (draft.nsfw === false && settings.nsfw === undefined) settings.nsfw = false
    if (draft.slowmode === 0 && settings.slowmode === undefined) settings.slowmode = 0
    if (draft.userLimit === 0 && settings.userLimit === undefined) settings.userLimit = 0
    if (draft.topic === '' && settings.topic === undefined) settings.topic = ''
  }
  return planChanges(config, state)
}
