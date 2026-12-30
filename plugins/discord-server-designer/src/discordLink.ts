import { snowflake } from '../engine/core/observation.ts'
import { InputError } from './model.ts'

export function guildId(input: string) {
  const text = input.trim()
  if (snowflake.safeParse(text).success) return text
  const parts =
    /^https:\/\/(?:(?:canary|ptb)\.)?discord\.com\/channels\/(\d+)(?:\/(\d+)(?:\/(\d+))?)?\/?(?:\?[^#\s]*)?(?:#[^\s]*)?$/i.exec(
      text,
    )
  if (!parts || parts.slice(1).some((value) => value !== undefined && !snowflake.safeParse(value).success))
    throw new InputError('Paste a Discord channel link or a server ID.')
  return parts[1]!
}
export function discordURL(id: string, application?: string) {
  const guild = snowflake.parse(id)
  if (application === undefined) return 'https://discord.com/channels/' + guild
  const client = snowflake.parse(application.trim())
  return (
    'https://discord.com/oauth2/authorize?' +
    new URLSearchParams({
      client_id: client,
      scope: 'bot',
      permissions: '0',
      guild_id: guild,
      disable_guild_select: 'true',
      integration_type: '0',
    }).toString()
  )
}
