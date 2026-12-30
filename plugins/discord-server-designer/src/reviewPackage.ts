import { z } from 'zod'
import { parseBindings, type Bindings, snowflake } from '../engine/core/observation.ts'
import { readJson } from '../engine/core/schema.ts'
import { validate, type Config, InputError } from './model.ts'
import { find } from './structure.ts'

const document = z.strictObject({
  version: z.literal(1),
  kind: z.literal('discord-review'),
  guildId: snowflake,
  resource: z.string().min(1).max(64),
  layout: z.unknown(),
  bindings: z.unknown(),
})
// Share only one existing target and, when needed, its parent binding.
export function packageReview(draft: Config, links: Bindings, resource: string) {
  const { category, role, channel } = find(draft, resource)
  if (!category && !role) throw new InputError('Choose an existing resource.')
  const ids = channel ? [category!.id, resource] : [resource]
  const selected = links.links.filter((item) => ids.includes(item.resourceId))
  if (
    !ids.every((id) => selected.filter((b) => b.resourceId === id).length === 1) ||
    new Set(selected.map((s) => s.discordId)).size !== ids.length
  )
    throw new InputError('Check the resource and parent links.')
  const bindings = parseBindings(JSON.stringify({ ...links, links: selected }))
  const layout = validate({
    version: 1,
    server: { name: 'Review', description: '' },
    roles: role ? [role] : [],
    categories: category
      ? [
          {
            id: category.id,
            name: category.name,
            roles: [],
            access: 'standard',
            channels: channel ? [channel] : [],
          },
        ]
      : [],
  })
  return { version: 1, kind: 'discord-review', guildId: links.guildId, resource, layout, bindings }
}
export function unpackReview(source: string, guild: string) {
  const raw = readJson(source, 65536, 'Review exceeds 64 KiB.')
  const parsed = document.parse(raw)
  const config = validate(parsed.layout)
  const bindings = parseBindings(JSON.stringify(parsed.bindings))
  if (parsed.guildId !== guild || bindings.guildId !== guild) throw new InputError('Wrong server.')
  const clean = packageReview(config, bindings, parsed.resource)
  if (
    JSON.stringify(config) !== JSON.stringify(clean.layout) ||
    bindings.links.length !== clean.bindings.links.length
  )
    throw new InputError('Only one target is supported.')
  return {
    guild,
    resource: parsed.resource,
    layout: JSON.stringify(config),
    bindings: JSON.stringify(bindings),
  }
}
