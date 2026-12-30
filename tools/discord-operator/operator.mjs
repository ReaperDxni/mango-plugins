import { isDeepStrictEqual } from 'node:util'
import { PermissionFlagsBits as P, Routes } from 'discord.js'
import { parse } from '../../plugins/discord-server-designer/src/model.ts'
import { bindObservation, parseBindings } from '../../plugins/discord-server-designer/engine/core/observation.ts'

// Deliberately separate from simulated plans. Only fresh API reads can be inputs.
// Each approval covers one existing resource and a fixed set of fields.
export function preview({ layout, bindings, guild, resource }, source) {
  const config = parse(layout, '', true)
  const links = parseBindings(bindings)
  const { observation, roles, bot } = source
  if (guild !== observation.guildId || guild !== links.guildId) throw Error('Wrong server.')
  const state = bindObservation(config, observation, links)
  const role = state.roles.find((r) => r.resourceId === resource)
  const item = role ?? state.channels.find((c) => c.resourceId === resource)
  if (!item) throw Error('Choose a confirmed ID.')
  const assigned = roles.filter((r) => bot.roleIds.includes(r.id))
  const grants = roles
    .filter((r) => r.id === guild || bot.roleIds.includes(r.id))
    .reduce((mask, r) => mask | BigInt(r.permissions), 0n)
  let effective = grants
  if (!role) {
    const rules = item.permission_overwrites
    const apply = (matches) => {
      const deny = matches.reduce((mask, r) => mask | BigInt(r.deny), 0n)
      const allow = matches.reduce((mask, r) => mask | BigInt(r.allow), 0n)
      effective = (effective & ~deny) | allow
    }
    apply(rules.filter((r) => r.type === 0 && r.id === state.guild))
    apply(rules.filter((r) => r.type === 0 && bot.roleIds.includes(r.id)))
    apply(rules.filter((r) => r.type === 1 && r.id === state.bot))
  }
  const required = role ? P.ManageRoles : P.ViewChannel | P.ManageChannels
  if (!(grants & P.Administrator) && (effective & required) !== required) throw Error('Missing permissions.')
  if (role) {
    const target = roles.find((r) => r.id === item.id)
    if (
      !target ||
      target.managed ||
      !assigned.some((r) => r.position > target.position) ||
      bot.roleIds.includes(target.id)
    )
      throw Error('Role outside managed hierarchy.')
  }
  const channel = config.categories.flatMap((c) => c.channels).find((c) => c.id === resource)
  const desired = channel ?? [...config.roles, ...config.categories].find((r) => r.id === resource)
  const before = {},
    after = {}
  function change(field, from, to) {
    if (from !== to) {
      before[field] = from
      after[field] = to
    }
  }
  change('name', item.name, desired.name)
  if (channel) {
    const parent = config.categories.find((c) => c.channels.includes(channel))
    if (state.channels.find((c) => c.resourceId === parent.id)?.id !== item.parent_id)
      throw Error('Review parent category binding first.')
    // An omitted option is not a request to erase an existing setting.
    const options = item.settings ?? {}
    if (channel.topic !== undefined) change('topic', options.topic ?? '', channel.topic)
    if (channel.slowmode !== undefined && ['text', 'voice', 'forum'].includes(channel.type))
      change('rate_limit_per_user', options.slowmode ?? 0, channel.slowmode)
    if (channel.userLimit !== undefined) change('user_limit', options.userLimit ?? 0, channel.userLimit)
  }
  if ('name' in after) {
    const peers = role ? state.roles : state.channels.filter((c) => c.parent_id === item.parent_id)
    if (peers.some((p) => p.id !== item.id && p.name.trim().toLowerCase() === after.name.trim().toLowerCase()))
      throw Error('Name collision.')
  }
  if (!Object.keys(after).length) throw Error('No supported changes.')
  return {
    guild,
    bot: bot.id,
    resource,
    kind: role ? 'role' : (channel?.type ?? 'category'),
    id: item.id,
    before,
    after,
  }
}

export function unchanged(first, next) {
  const stable = ({ observation, bot, roles }) => ({
    guild: observation.guildId,
    state: observation.state,
    bot,
    roles,
  })
  return isDeepStrictEqual(stable(first), stable(next))
}

export async function reviewOne({ read, files, confirm, record, patch, now = Date.now }) {
  const input = await files()
  const first = await read()
  const plan = preview(input, first)
  const expires = now() + 120000
  if (!(await confirm(structuredClone(plan)))) return 'Cancelled'
  const fresh = await read()
  const latest = await files()
  if (
    now() >= expires ||
    !isDeepStrictEqual(input, latest) ||
    !unchanged(first, fresh) ||
    !isDeepStrictEqual(plan, preview(latest, fresh))
  )
    throw Error('Expired or outdated review.')
  await record('pending', plan, fresh.observation)
  const route = plan.kind === 'role' ? Routes.guildRole(plan.guild, plan.id) : Routes.channel(plan.id)
  try {
    if (now() >= expires) throw Error('Expired approval.')
    await patch(route, plan.after)
    const result = await read()
    const item = (plan.kind === 'role' ? result.observation.state.roles : result.observation.state.channels).find(
      (r) => r.id === plan.id,
    )
    if (!item || result.observation.guildId !== plan.guild || result.bot.id !== plan.bot)
      throw Error('Unexpected response.')
    const actual = {
      name: item.name,
      topic: item.settings?.topic ?? '',
      rate_limit_per_user: item.settings?.slowmode ?? 0,
      user_limit: item.settings?.userLimit ?? 0,
    }
    if (!Object.entries(plan.after).every(([key, value]) => actual[key] === value))
      throw Error('Check the resource before retrying.')
    await record('verified', plan, result.observation)
    return 'Verified'
  } catch {
    await record('unverified', plan)
    throw Error('Unverified change. Check the server and audit log before retrying.')
  }
}
