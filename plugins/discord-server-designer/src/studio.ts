import { z } from 'zod'
import { bytes, InputError, type Config } from './model.ts'
import { validateCatalog } from '../engine/community/message-catalog.ts'
import { createMessageSession } from '../engine/community/messages.ts'
import { defaults, demo } from './administration.ts'

const hex = z.string().regex(/^#[0-9a-f]{6}$/i)
const image = z.string().regex(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/)
const role = z.strictObject({ id: z.string(), color: hex, hoist: z.boolean(), mentionable: z.boolean() })
const message = z.strictObject({
  id: z.string(),
  channelId: z.string(),
  content: z.string().max(2000),
  title: z.string().max(256),
  description: z.string().max(4096),
  color: hex,
  footer: z.string().max(2048),
  fields: z.array(z.strictObject({ name: z.string().max(256), value: z.string().max(1024) })).max(25),
})
const studio = z.strictObject({
  icon: image.optional(),
  banner: image.optional(),
  roles: z.array(role).max(249),
  messages: z.array(message).max(100),
})
export type Studio = z.infer<typeof studio>
export function validateStudio(input: unknown) {
  const result = studio.safeParse(input)
  if (!result.success || bytes(JSON.stringify(result.data)) > 84000)
    throw new InputError('Check studio settings. Keep local artwork and messages under 84 KB combined.')
  return result.data
}
export function catalog(config: Config, data: Studio) {
  const templates = data.messages.map((m) => ({
    id: m.id,
    content: m.content || undefined,
    embeds:
      m.title || m.description || m.footer || m.fields.length
        ? [
            {
              title: m.title || undefined,
              description: m.description || undefined,
              color: m.color,
              footer: m.footer || undefined,
              fields: m.fields,
            },
          ]
        : [],
  }))
  const messages = data.messages.map((m) => ({
    id: m.id,
    templateId: m.id,
    channelId: m.channelId,
    label: (m.title || m.content || 'Message').split('\n')[0]!.slice(0, 80).trim() || 'Message',
  }))
  const value = validateCatalog({ version: 1, templates, messages })
  const { fixture } = demo(config)
  fixture.everyone.push('EmbedLinks')
  const session = createMessageSession({
    layout: config,
    community: defaults(config),
    fixture,
    threads: [],
    catalog: value,
  })
  const previews = value.messages.map((m) => session.preview(m.id, 'member', 'Alex'))
  return { value, previews }
}
