import { InputError, validate, type Channel, type Config } from './model.ts'

export type BulkChannelChanges = { categoryId?: string; slowmode?: number; nsfw?: boolean }

export function previewChannelChanges(config: Config, ids: readonly string[], changes: BulkChannelChanges) {
  if (!Array.isArray(ids) || !ids.length) throw new InputError('Select at least one channel.')
  const pending = new Set(ids)
  if (pending.size !== ids.length) throw new InputError('Select each channel only once.')
  const { categoryId, slowmode, nsfw } = changes
  if (slowmode !== undefined && (!Number.isInteger(slowmode) || slowmode < 0 || slowmode > 21600))
    throw new InputError('Slowmode must be a whole number from 0 to 21600 seconds.')
  if (nsfw !== undefined && typeof nsfw !== 'boolean')
    throw new InputError('Age restriction must be true or false.')

  const draft = validate(config)
  const target = draft.categories.find((category) => category.id === categoryId)
  if (categoryId !== undefined && !target) throw new InputError('Choose an existing destination category.')

  const changedIds: string[] = []
  const moved: Channel[] = []
  for (const category of draft.categories) {
    const kept: Channel[] = []
    for (const channel of category.channels) {
      if (!pending.delete(channel.id)) {
        kept.push(channel)
        continue
      }
      const moving = target !== undefined && category !== target
      const changeSlowmode = slowmode !== undefined && slowmode !== (channel.slowmode ?? 0)
      const changeAge = nsfw !== undefined && nsfw !== (channel.nsfw ?? false)
      if (changeSlowmode) channel.slowmode = slowmode
      if (changeAge) channel.nsfw = nsfw
      if (moving || changeSlowmode || changeAge) changedIds.push(channel.id)
      if (moving) moved.push(channel)
      else kept.push(channel)
    }
    category.channels = kept
  }
  if (pending.size) throw new InputError('Select only existing channels.')
  if (target) {
    if (target.channels.length + moved.length > 50)
      throw new InputError('The destination category can contain at most 50 channels.')
    target.channels.push(...moved)
  }
  return { config: validate(draft), changedIds }
}
