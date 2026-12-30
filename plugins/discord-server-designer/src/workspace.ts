import { format, InputError, parse, toLegacy, validate, type Config, type Resource } from './model.ts'

export interface Link {
  root: string
  path: string
  legacy: boolean
  fileHash: string
  draftHash: string
}

export interface Workspace {
  readonly active: boolean
  root: string
  list(folder: string): Promise<{ name: string; isDir: boolean }[]>
  read(path: string): Promise<string>
  save(path: string, value: string): Promise<void>
  replace(path: string, value: string, expected: string): Promise<void>
  saveBot(link: Link, value: string, expected: string, current: () => boolean): Promise<void>
  saveCommunity(link: Link, value: string, expected: string, config: Config, current: () => boolean): Promise<void>
  browse?(url: string): void
  open(path: string): void
  subscribe(handler: () => void): () => void
}

// The opt-in file cannot supply a path. Also recognize a checkout in a
// same-named wrapper folder without searching other projects or recursing.
export async function autoLinkTarget(workspace: Workspace) {
  const marker = 'discord-designer.json'
  const rootName = workspace.root.split(/[\\/]/).at(-1)
  let entries = await workspace.list('')
  let prefix = ''
  if (rootName && entries.length === 1 && entries[0]!.isDir && entries[0]!.name === rootName) {
    entries = await workspace.list(rootName)
    prefix = rootName + '/'
  }
  if (!entries.some((entry) => !entry.isDir && entry.name === marker)) return
  const options = JSON.parse(await workspace.read(prefix + marker))
  if (options?.autoLink !== true) return
  const path = prefix + 'config/server.json'
  return { path, key: 'recent.' + (await digest(resolvePath(workspace.root, path))) }
}

export function safeName(name: string) {
  return (
    !!name &&
    !/^[. ]|[. ]$|[\/\\:*?"<>|\p{Cc}\p{Cf}]/u.test(name) &&
    !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name)
  )
}

export function resolvePath(root: string, relative: string, folder = false) {
  const environment = /^env:\/\/[^/\\]+\/[^/\\]+\/[^\\]*$/u.test(root) &&
    root.slice(6).split('/').every((part) => part !== '.' && part !== '..')
  if (!(environment || root.startsWith('/') || /^[a-z]:[\\/]/i.test(root) || root.startsWith('\\\\')))
    throw new InputError('Open a Mango project first.')
  if (!relative && folder) return root
  if (relative.length > 3000 || !relative.split('/').every(safeName) || (!folder && !/\.json$/i.test(relative)))
    throw new InputError('Choose a JSON file inside the current project.')
  return root.replace(/[\\/]$/, '') + '/' + relative
}

export async function digest(text: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function serialize(config: Config, legacy: boolean) {
  return legacy ? toLegacy(config) : format(config)
}

export async function baseline(
  root: string,
  path: string,
  legacy: boolean,
  text: string,
  config: Config,
): Promise<Link> {
  resolvePath(root, path)
  return { root, path, legacy, fileHash: await digest(text), draftHash: await digest(serialize(config, legacy)) }
}

export function loadFile(text: string, name?: string) {
  const config = parse(text, name)
  return { config, legacy: !('version' in JSON.parse(text)) }
}

// Legacy documents have no IDs. Match only unchanged names within the same parent.
function matchLegacy(before: Config, next: Config) {
  function reuse<T extends Resource>(old: T[], items: T[], key: (r: T) => string) {
    const pool = [...old]
    for (const item of items) {
      const index = pool.findIndex((other) => key(item) === key(other))
      if (index >= 0) item.id = pool.splice(index, 1)[0]!.id
    }
  }
  const oldIds = next.roles.map((r) => r.id)
  reuse(before.roles, next.roles, (r) => r.name)
  reuse(before.categories, next.categories, (c) => c.name)
  for (const c of next.categories) {
    c.roles = c.roles.map((id) => next.roles[oldIds.indexOf(id)]!.id)
    const previous = before.categories.find((old) => old.id === c.id)
    if (previous) reuse(previous.channels, c.channels, (ch) => ch.type + ':' + ch.name)
  }
  return validate(next)
}

export async function compare(link: Link, draft: Config, text: string) {
  const { config, legacy } = loadFile(text, draft.server.name)
  if (legacy !== link.legacy) throw new InputError('File format changed. Unlink and open it as a new project.')
  const disk = legacy ? matchLegacy(draft, config) : config
  const next = await baseline(link.root, link.path, legacy, text, disk)
  let proposed = ''
  let reason = ''
  try {
    proposed = serialize(draft, legacy)
  } catch (e) {
    if (!(e instanceof InputError)) throw e
    reason = e.message
  }
  const draftHash = await digest(proposed)
  const state =
    draftHash === next.draftHash
      ? 'synced'
      : next.draftHash === link.draftHash
        ? 'modified'
        : draftHash === link.draftHash
          ? 'incoming'
          : 'conflict'
  return { state, disk, next, text, proposed, reason } as const
}

export async function replaceChecked(
  path: string,
  value: string,
  expected: string,
  read: (path: string) => Promise<string>,
  write: (path: string, value: string) => Promise<void>,
) {
  const file = await read(path)
  if (file !== expected) throw new InputError('File changed after review. Refresh before saving.')
  const previous = loadFile(file)
  const replacement = loadFile(value)
  if (previous.legacy !== replacement.legacy) throw new InputError('Cannot change the linked format.')
  await write(path, value)
  if ((await read(path)) !== value) throw new InputError('Could not verify the saved file. Refresh and compare.')
}

// Summarize the result of replacing the file with the draft. Keep JSON as the exact review.
function resources(config: Config) {
  const result = new Map<string, { name: string; type: string; parent: string; index: number; settings: string }>()
  function put(item: Resource, type: string, index: number, parent = '', settings: unknown = {}) {
    result.set(item.id, { name: item.name, type, parent, index, settings: JSON.stringify(settings) })
  }
  config.roles.forEach((role, index) => put(role, 'Role', index))
  config.categories.forEach((c, index) => {
    put(c, 'Category', index, '', { access: c.access, roles: c.roles })
    c.channels.forEach(({ id, name, ...settings }, i) => put({ id, name }, 'Channel', i, c.id, settings))
  })
  return result
}
export function summary(file: Config, draft: Config, destinationAccess?: ReadonlyMap<string, string>) {
  const changes: string[] = []
  if (file.server.name !== draft.server.name)
    changes.push('Rename server from ' + file.server.name + ' to ' + draft.server.name)
  if (file.server.description !== draft.server.description) changes.push('Edit server description')
  const before = resources(file)
  const after = resources(draft)
  function destination(parent: string) {
    if (!parent) return ''
    const access = destinationAccess?.get(parent)
    return ' to “' + after.get(parent)!.name + '”' + (access ? ' (' + access + ')' : '')
  }
  for (const [id, old] of before) {
    if (after.get(id)?.type !== old.type) changes.push('Remove ' + old.type.toLowerCase() + ' “' + old.name + '”')
  }
  for (const [id, current] of after) {
    const old = before.get(id)
    const label = current.type.toLowerCase() + ' “' + current.name + '”'
    if (old?.type !== current.type) {
      changes.push('Add ' + label + destination(current.parent))
      continue
    }
    if (old.name !== current.name)
      changes.push('Rename ' + old.type.toLowerCase() + ' “' + old.name + '” to “' + current.name + '”')
    if (old.parent !== current.parent) changes.push('Move ' + label + destination(current.parent))
    else if (old.index !== current.index) changes.push('Move ' + label + ' to position ' + (current.index + 1))
    if (old.settings !== current.settings)
      changes.push('Edit ' + label + (current.type === 'Category' ? ' access' : ' settings'))
  }
  return changes
}
