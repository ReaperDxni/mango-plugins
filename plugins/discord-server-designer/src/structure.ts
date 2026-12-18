import { InputError, type Config, type Resource } from './model.ts'

export function find(config: Config, id: string) {
  const role = config.roles.find((r) => r.id === id)
  const category = config.categories.find((c) => c.id === id || c.channels.some((ch) => ch.id === id))
  const channel = category?.channels.find((ch) => ch.id === id)
  return { category, channel, role, item: channel ?? category ?? role }
}

function take<T extends Resource>(list: T[], id: string) {
  const index = list.findIndex((item) => item.id === id)
  if (index < 0) throw new InputError('Select an existing resource.')
  return list.splice(index, 1)[0]!
}
export function remove(config: Config, id: string) {
  const { channel, category, role } = find(config, id)
  if (channel) take(category!.channels, id)
  else if (role) {
    take(config.roles, id)
    for (const c of config.categories) c.roles = c.roles.filter((r) => r !== id)
  } else take(config.categories, id)
}

export function duplicate(config: Config, id: string) {
  const { category, channel, role, item } = find(config, id)
  if (!item) throw new InputError('Select an existing resource.')
  const copy = { id: crypto.randomUUID(), name: item.name + ' copy' }
  if (channel) category!.channels.push({ ...channel, ...copy })
  else if (role) config.roles.push(copy)
  else
    config.categories.push({
      ...category!,
      ...copy,
      channels: category!.channels.map((ch) => ({ ...ch, id: crypto.randomUUID() })),
    })
  return copy.id
}

export function move(config: Config, id: string, parent: string, position: number) {
  const { category, channel, role } = find(config, id)
  if (channel) {
    const target = config.categories.find((c) => c.id === parent)
    if (!target) throw new InputError('Choose an existing category.')
    target.channels.splice(position, 0, take(category!.channels, id))
  } else if (role) config.roles.splice(position, 0, take(config.roles, id))
  else config.categories.splice(position, 0, take(config.categories, id))
}

export function warnings(config: Config) {
  const issues: string[] = []
  if (!config.categories.length) issues.push('The server has no categories.')
  for (const cat of config.categories) {
    if (!cat.channels.length) issues.push(cat.name + ' has no channels.')
    if (cat.access !== 'standard' && !cat.roles.length)
      issues.push(cat.name + ' has no roles assigned to its access preset.')
    if (cat.access === 'standard' && cat.roles.length)
      issues.push(cat.name + ' has role references that do not restrict public access.')
    const names = cat.channels.map((ch) => ch.name.toLowerCase())
    if (new Set(names).size !== names.length) issues.push(cat.name + ' has duplicate channel names.')
  }
  return issues
}
