import { audio, InputError, validate, type Category, type Channel, type Config, type Resource } from './model.ts'
import type { Project } from './projects.ts'
import { summary } from './workspace.ts'

export interface Checkpoint {
  id: string
  projectId: string
  name: string
  createdAt: string
  config: Config
}

export function createCheckpoint(project: Project, name: string): Checkpoint {
  return validateCheckpoint({
    id: crypto.randomUUID(),
    projectId: project.id,
    name,
    createdAt: new Date().toISOString(),
    config: project.config,
  }, project.id)
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value)
}

export function validateCheckpoint(input: unknown, projectId: string): Checkpoint {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new InputError('Expected a checkpoint object.')
  const fields = ['id', 'projectId', 'name', 'createdAt', 'config']
  if (Object.keys(input).length !== fields.length || fields.some((key) => !Object.hasOwn(input, key)))
    throw new InputError('Missing or unsupported checkpoint fields.')
  const { id, projectId: owner, name, createdAt, config } = input as Record<string, unknown>
  if (!validId(id)) throw new InputError('Invalid checkpoint ID.')
  if (!validId(owner) || owner !== projectId) throw new InputError('This checkpoint does not belong to this project.')
  if (typeof name !== 'string' || !name.trim() || name.length > 100 || /[\p{Cc}\p{Cs}]/u.test(name))
    throw new InputError('Enter a single-line checkpoint name of 1–100 characters.')
  if (typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt)) ||
      new Date(createdAt).toISOString() !== createdAt)
    throw new InputError('Invalid checkpoint date.')
  return { id, projectId, name: name.trim(), createdAt, config: validate(config) }
}

// Give the workspace summary only structure and names. Settings are compared field by field below.
function structure(config: Config): Config {
  function label({ id, name }: Resource) {
    return { id, name: name + ' (' + id + ')' }
  }
  return {
    ...config,
    roles: config.roles.map(label),
    categories: config.categories.map((category) => ({
      ...label(category),
      access: 'standard',
      roles: [],
      channels: category.channels.map((channel) => ({ ...label(channel), type: 'text' })),
    })),
  }
}

const presets = { standard: 'Public', private: 'Private', announcements: 'Read only' }

function roleLabels(config: Config) {
  const names = new Map(config.roles.map(({ id, name }) => [id, name + ' (' + id + ')']))
  return (category: Category) => {
    if (!category.roles.length) return 'none'
    const list = category.roles.map((id) => names.get(id)).join(', ')
    return category.access === 'standard' ? list + ' (inactive)' : list
  }
}

function slowmode(seconds = 0) {
  return seconds ? seconds + (seconds === 1 ? ' second' : ' seconds') : 'Off'
}

function limit(channel: Channel) {
  return audio(channel.type) ? String(channel.userLimit || 'Unlimited') : 'Not applicable'
}

function topic(channel: Channel) {
  if (audio(channel.type)) return 'Not applicable'
  return channel.topic ? JSON.stringify(channel.topic) : 'None'
}

export function previewRestore(project: Project, checkpoint: Checkpoint) {
  const { config } = validateCheckpoint(checkpoint, project.id)
  const draft = validate(project.config)
  const destinationAccess = new Map(config.categories.map(({ id, access }) => [id, presets[access]]))
  const changes = summary(structure(draft), structure(config), destinationAccess)
  const categories = new Map(draft.categories.map((category) => [category.id, category]))
  const channels = new Map(draft.categories.flatMap((c) => c.channels).map((channel) => [channel.id, channel]))
  const currentRoles = roleLabels(draft)
  const savedRoles = roleLabels(config)

  function change(label: string, field: string, from: string, to: string) {
    if (from !== to) changes.push(`Change ${label} ${field} from ${from} to ${to}`)
  }

  for (const category of config.categories) {
    const current = categories.get(category.id)
    if (current) {
      const label = `category “${category.name} (${category.id})”`
      change(label, 'access', presets[current.access], presets[category.access])
      if (current.roles.join(',') !== category.roles.join(',') || current.access !== category.access)
        change(label, 'selected roles', currentRoles(current), savedRoles(category))
    }
    for (const channel of category.channels) {
      const old = channels.get(channel.id)
      if (!old) continue
      const label = `channel “${channel.name} (${channel.id})”`
      change(label, 'type', old.type, channel.type)
      change(label, 'age restriction', old.nsfw ? 'On' : 'Off', channel.nsfw ? 'On' : 'Off')
      change(label, 'slowmode', slowmode(old.slowmode), slowmode(channel.slowmode))
      change(label, 'user limit', limit(old), limit(channel))
      change(label, 'topic', topic(old), topic(channel))
    }
  }
  return { config, changes }
}
