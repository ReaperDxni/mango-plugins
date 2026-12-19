// Synced from discord-core/src/compare.ts by sync-engine.mjs
import { OverwriteType, PermissionFlagsBits as P } from 'discord-api-types/v10'
import { SetupError } from './errors.ts'
import type { Category } from './schema.ts'

type Rule = { id: string, type: number, allow: string, deny: string }
const posting = P.SendMessages | P.SendMessagesInThreads | P.CreatePublicThreads | P.CreatePrivateThreads

export function rules(category: Category, guild: string, bot: string, roles: Map<string, string>): Rule[] {
  if (category.access === 'standard') return []
  const hidden = category.access === 'private'
  const result: Rule[] = [
    { type: OverwriteType.Role, id: guild, allow: '0', deny: String(hidden ? P.ViewChannel : posting) },
  ]
  if (hidden) {
    result.push({ type: OverwriteType.Member, id: bot, allow: String(P.ViewChannel), deny: '0' })
  }
  for (const role of category.roles) {
    const id = roles.get(role)
    if (!id) throw new SetupError('Missing role ' + role)
    result.push({ type: OverwriteType.Role, id, allow: String(hidden ? P.ViewChannel : P.SendMessages), deny: '0' })
  }
  return result
}
