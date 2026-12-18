export const types = ['text', 'voice', 'announcement', 'forum', 'stage'] as const
export const access = ['standard', 'private', 'announcements'] as const
export type Kind = (typeof types)[number]
export interface Resource {
  id: string
  name: string
}
export interface Channel extends Resource {
  type: Kind
  topic?: string
  slowmode?: number
  userLimit?: number
  nsfw?: boolean
}
export interface Category extends Resource {
  access: (typeof access)[number]
  roles: string[]
  channels: Channel[]
}
export interface Config {
  version: 1
  server: { name: string; description: string }
  roles: Resource[]
  categories: Category[]
}

export function resource(name: string): Resource {
  return { id: crypto.randomUUID(), name }
}
export function audio(kind: Kind) {
  return kind === 'voice' || kind === 'stage'
}

export class InputError extends Error {}
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new InputError(message)
}
function record(value: unknown, path: string, keys: string): Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value), path + ' must be an object.')
  for (const key of Object.keys(value))
    check(keys.split(' ').includes(key), path + ' has an unsupported field "' + key.slice(0, 60) + '".')
  return value as Record<string, unknown>
}
function list(value: unknown, path: string, max = 500) {
  check(Array.isArray(value) && value.length <= max, path + ' must be an array with at most ' + max + ' entries.')
  return value as unknown[]
}
function string(value: unknown, path: string, max = 100, min = 1) {
  check(
    typeof value === 'string' &&
      !/\p{Cs}/u.test(value) &&
      value.trim().length >= min &&
      value.length <= max &&
      !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value) &&
      (min === 0 || !/[\r\n\t]/.test(value)),
    path + ' must be text (' + min + '–' + max + ' characters).',
  )
  return value
}
function number(value: unknown, path: string, max: number) {
  check(
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max,
    path + ' must be a whole number from 0 to ' + max + '.',
  )
  return value
}
function option<T extends string>(value: unknown, path: string, options: readonly T[]): T {
  check(options.includes(value as T), path + ' must be one of ' + options.join(', ') + '.')
  return value as T
}

export function validate(input: unknown): Config {
  const root = record(input, 'Configuration', 'version server roles categories')
  check(root.version === 1, 'Unsupported configuration version. Expected version 1.')
  const server = record(root.server, 'server', 'name description')
  const ids = new Set<string>()
  function identity(item: Record<string, unknown>, path: string) {
    const id = string(item.id, path + '.id', 64)
    check(
      /^[A-Za-z0-9_-]+$/.test(id) && !ids.has(id),
      path + ' needs a unique alphanumeric ID (dash and underscore allowed).',
    )
    ids.add(id)
    return { id, name: string(item.name, path + '.name') }
  }
  const names = new Set(['@everyone'])
  const roles = list(root.roles, 'roles', 249).map((value, i) => {
    const path = 'roles[' + i + ']'
    const role = identity(record(value, path, 'id name'), path)
    check(!names.has(role.name.trim()), path + ' duplicates a role or uses the reserved @everyone name.')
    names.add(role.name.trim())
    return role
  })
  let total = 0
  const categories = list(root.categories, 'categories').map((value, i) => {
    const path = 'categories[' + i + ']'
    const c = record(value, path, 'id name access roles channels')
    const item = identity(c, path)
    const refs = list(c.roles, path + '.roles', 249).map((id) => {
      check(typeof id === 'string' && roles.some((role) => role.id === id), path + ' references an unknown role.')
      return id
    })
    check(new Set(refs).size === refs.length, path + ' has a duplicate role reference.')
    const channels = list(c.channels, path + '.channels', 50).map((raw, j) => {
      const field = path + '.channels[' + j + ']'
      const ch = record(raw, field, 'id name type topic userLimit slowmode nsfw')
      const type = option(ch.type, field + '.type', types)
      const result: Channel = { ...identity(ch, field), type }
      if ('topic' in ch) {
        check(!audio(type), field + ' cannot have a topic.')
        result.topic = string(ch.topic, field + '.topic', type === 'forum' ? 4096 : 1024, 0)
      }
      if ('userLimit' in ch) {
        check(audio(type), field + ' cannot have a user limit.')
        result.userLimit = number(ch.userLimit, field + '.userLimit', type === 'stage' ? 10000 : 99)
      }
      if ('slowmode' in ch) result.slowmode = number(ch.slowmode, field + '.slowmode', 21600)
      if ('nsfw' in ch) {
        check(typeof ch.nsfw === 'boolean', field + '.nsfw must be true or false.')
        result.nsfw = ch.nsfw
      }
      return result
    })
    total += 1 + channels.length
    check(total <= 500, 'At most 500 categories and channels combined.')
    return { ...item, access: option(c.access, path + '.access', access), roles: refs, channels }
  })
  const config: Config = {
    version: 1,
    server: {
      name: string(server.name, 'server.name', 100, 2),
      description: string(server.description, 'server.description', 1000, 0),
    },
    roles,
    categories,
  }
  check(bytes(JSON.stringify(config)) <= 900000, 'Configuration exceeds the local storage limit of 900 KB.')
  return config
}

export function bytes(s: string) {
  return new TextEncoder().encode(s).length
}
export function format(config: Config) {
  return JSON.stringify(validate(config), null, 2) + '\n'
}

export function legacy(input: unknown, name: string): Config {
  const root = record(input, 'Legacy configuration', 'roles categories')
  const roles = list(root.roles, 'roles', 249).map((role) => resource(string(role, 'Role name')))
  const categories = list(root.categories, 'categories').map((raw, i) => {
    const path = 'categories[' + i + ']'
    const c = record(raw, path, 'name access roles text voice')
    const channels = (type: 'text' | 'voice') =>
      list(type in c ? c[type] : [], path + '.' + type, 50).map((value) => ({
        ...resource(string(value, path + '.' + type)),
        type,
      }))
    return {
      ...resource(string(c.name, path + '.name')),
      access: c.access,
      roles: list('roles' in c ? c.roles : [], path + '.roles', 249).map((value) => {
        const role = roles.find((r) => r.name === value)
        check(role, path + ' references an unknown role.')
        return role.id
      }),
      channels: [...channels('text'), ...channels('voice')],
    }
  })
  return validate({ version: 1, server: { name, description: '' }, roles, categories })
}

// JSON.parse accepts duplicate keys. Check decoded property names before using its result.
export function parse(text: string, legacyName = 'Imported server', versionedOnly = false) {
  check(bytes(text) <= 1500000, 'JSON exceeds the 1.5 MB import limit.')
  let obj: unknown
  try {
    obj = JSON.parse(text)
  } catch {
    throw new InputError('Invalid JSON. Check quotation marks, commas and brackets.')
  }
  const stack: Set<string>[] = []
  for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)) {
    if (token === '{') stack.push(new Set())
    else if (token === '}') stack.pop()
    else if (token.endsWith(':')) {
      const key = JSON.parse(token.slice(0, -1))
      check(!stack.at(-1)?.has(key), 'Duplicate JSON property. Keep each key only once.')
      stack.at(-1)?.add(key)
    }
  }
  return !versionedOnly && obj && typeof obj === 'object' && !('version' in obj)
    ? legacy(obj, legacyName)
    : validate(obj)
}

export function legacyIssues(config: Config) {
  const issues = new Set<string>()
  if (config.server.description) issues.add('Server description')
  for (const c of config.categories) {
    let voice = false
    for (const ch of c.channels) {
      if (ch.type === 'voice') voice = true
      else if (ch.type !== 'text') issues.add(ch.name + ' (' + ch.type + ' channel)')
      else if (voice) issues.add(c.name + ' (text after voice)')
      if (ch.topic || ch.slowmode || ch.userLimit || ch.nsfw) issues.add(ch.name + ' (custom channel settings)')
    }
  }
  return [...issues]
}
export function toLegacy(config: Config) {
  const { roles, categories } = validate(config)
  const issues = legacyIssues(config)
  check(!issues.length, 'Legacy JSON cannot represent ' + issues.join(', ') + '.')
  return (
    JSON.stringify(
      {
        roles: roles.map((r) => r.name),
        categories: categories.map((c) => {
          const group = (type: Kind) => c.channels.filter((ch) => ch.type === type).map((ch) => ch.name)
          return {
            name: c.name,
            access: c.access,
            ...(c.roles.length ? { roles: c.roles.map((id) => roles.find((r) => r.id === id)!.name) } : {}),
            ...(group('text').length ? { text: group('text') } : {}),
            ...(group('voice').length ? { voice: group('voice') } : {}),
          }
        }),
      },
      null,
      2,
    ) + '\n'
  )
}
