import { type Config, type Kind, type Resource, validate } from './model.ts'
import { baseName } from './channelDesign.ts'
import { setupIssues, validSetupName } from './setupIssues.ts'
import { assertLiveCompatible } from '../engine/core/compatibility.ts'

export interface SetupChange {
  id: string
  kind: Kind | 'role' | 'category'
  parent?: string
  name: string
  proposed?: string
  toText?: boolean
  omitTopic?: boolean
  problem?: string
}
export interface SetupReview {
  changes: SetupChange[]
  blocked: { id?: string; reason: string }[]
  copy?: Config
}

// The CC creation command matches by name. Reserve valid originals before
// allocating replacements so a decorated name can never displace a plain one.
function suggestion(source: string, text: boolean) {
  // Retain intentional numbering even when the decorative separator is unsupported.
  const label = /^\d{2,3} ﹒ /.test(source) ? source : baseName(source)
  if (text) {
    return label
      .normalize('NFC')
      .toLowerCase()
      .replaceAll('ä', 'ae')
      .replaceAll('ö', 'oe')
      .replaceAll('ü', 'ue')
      .replaceAll('ß', 'ss')
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
  }
  return label
    .normalize('NFC')
    .replace(/[^\p{L}\p{N} _-]+/gu, ' ')
    .replace(/^[\s_-]+/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function shorten(value: string, length: number) {
  return value
    .slice(0, length)
    .replace(/[\uD800-\uDBFF]$/, '')
    .trimEnd()
    .replace(/-+$/, '')
}

function proposals<T extends Resource>(items: T[], isText: (resource: T) => boolean) {
  const occupied = new Set<string>()
  const changed: T[] = []
  const result = new Map<string, string>()
  for (const item of items) {
    const key = item.name.toLowerCase()
    if (!validSetupName(item.name, isText(item)) || occupied.has(key)) changed.push(item)
    else occupied.add(key)
  }
  for (const item of changed) {
    const stem = suggestion(item.name, isText(item))
    let label = shorten(stem, 100)
    for (let i = 2; label && occupied.has(label.toLowerCase()); i++) {
      const suffix = '-' + i
      label = shorten(stem, 100 - suffix.length) + suffix
    }
    if (label) occupied.add(label.toLowerCase())
    result.set(item.id, label)
  }
  return result
}

// Only the returned V1 copy can be exported. A partial layout is never exposed.
export function prepareSetup(source: Config, edits: ReadonlyMap<string, string> = new Map()): SetupReview {
  const draft = validate(source)
  const changes = new Map<string, SetupChange>()
  const blocked: SetupReview['blocked'] = []
  function change(item: Resource, kind: SetupChange['kind'], parent?: string) {
    let entry = changes.get(item.id)
    if (!entry) {
      entry = { id: item.id, name: item.name, kind, parent }
      changes.set(item.id, entry)
    }
    return entry
  }
  function names<T extends Resource>(items: T[], kindOf: (item: T) => SetupChange['kind'], parent?: string) {
    const isText = (item: T) => ['text', 'announcement'].includes(kindOf(item))
    const defaults = proposals(items, isText)
    const used = new Set(
      items.filter((item) => !defaults.has(item.id)).map((item) => item.name.toLowerCase()),
    )
    for (const item of items) {
      const proposed = defaults.get(item.id)
      if (proposed === undefined) continue
      const row = change(item, kindOf(item), parent)
      const value = edits.get(item.id) ?? proposed
      const text = isText(item)
      row.proposed = value
      if (!validSetupName(value, text)) {
        row.problem = text
          ? 'Use 1–100 lowercase letters a–z, digits and single hyphens between words.'
          : 'Start with a letter or digit. Use up to 100 letters, digits, spaces, underscores or hyphens.'
      } else if (used.has(value.toLowerCase())) {
        row.problem = 'Name already used in this group. Choose another name.'
      }
      used.add(value.toLowerCase())
      item.name = value
    }
  }

  names(draft.roles, () => 'role')
  names(draft.categories, () => 'category')
  if (!draft.categories.length) blocked.push({ reason: 'Add a category with at least one channel.' })
  for (const category of draft.categories) {
    const parent = changes.get(category.id)?.name ?? category.name
    if (!category.channels.length)
      blocked.push({ id: category.id, reason: parent + ' needs at least one channel.' })
    if (category.access !== 'standard' && !category.roles.length)
      blocked.push({ id: category.id, reason: parent + ' needs a role for its access preset.' })
    names(category.channels, (item) => item.type, parent)
    for (const channel of category.channels) {
      const reasons: string[] = []
      if (channel.type === 'forum' || channel.type === 'stage') reasons.push(channel.type + ' channel')
      if (channel.type === 'voice' && category.access === 'announcements')
        reasons.push('voice in a read-only category')
      if (channel.nsfw) reasons.push('age restriction')
      if (channel.slowmode) reasons.push('slowmode')
      if (channel.userLimit) reasons.push('user limit')
      if (reasons.length) {
        const label = changes.get(channel.id)?.name ?? channel.name
        blocked.push({ id: channel.id, reason: parent + ' / ' + label + ' · ' + reasons.join(', ') })
        continue
      }
      if (channel.topic) {
        change(channel, channel.type, parent).omitTopic = true
        delete channel.topic
      }
      if (channel.type === 'announcement') {
        change(channel, channel.type, parent).toText = true
        channel.type = 'text'
      }
    }
  }
  // Put changes beyond plain renaming first, even on a short screen.
  const priority = (row: SetupChange) => (row.omitTopic || row.toText ? 0 : row.kind === 'role' ? 1 : 2)
  const ordered = [...changes.values()].sort((a, b) => priority(a) - priority(b))
  const review: SetupReview = { changes: ordered, blocked }
  if (blocked.length || review.changes.some((row) => row.problem)) return review
  try {
    const copy = validate(draft)
    assertLiveCompatible(copy)
    review.copy = copy
  } catch {
    const issues = setupIssues(draft)
    for (const reason of issues.length ? issues : ['The copy exceeds the V1 layout limits.'])
      blocked.push({ reason })
  }
  return review
}
