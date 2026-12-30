import { z } from 'zod'
import { readJson } from '../engine/core/schema.ts'
import {
  baseName,
  cases,
  formatName,
  iconFor,
  nameMatcher,
  singleNamePattern,
  patterns,
  type NameStyle,
} from './channelDesign.ts'
import { InputError, validate, type Config, type Category } from './model.ts'

const printable = z.string().regex(/^[^\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]+$/u)
const pattern = printable.refine(singleNamePattern)
const styleSchema = z.strictObject({
  version: z.literal(1),
  name: printable.max(48).refine((name) => name.trim() === name && Boolean(name)),
  categoryPattern: pattern,
  categoryCase: z.enum(cases),
  channelPattern: pattern,
  channelCase: z.enum(cases),
})
export type ServerStyle = z.infer<typeof styleSchema>

const headings = {
  Framed: '━━ {name} ━━',
  Emoji: '{icon}  ·  {name}',
  Orbit: '◉  {name}  ⸱  {icon}',
  Garden: '❀  {name}  ❀',
  Arcade: '◢ {name} ◤',
  Studio: '╭─ {name} ─╮',
  Symbols: '◇ {name}',
  Minimal: '— {name} —',
  Index: '{n}  /  {name}',
  Broadcast: '{icon}  ──  {name}',
  Plain: '{name}',
} satisfies Record<NameStyle, string>
export const serverStyles: ServerStyle[] = (Object.keys(headings) as NameStyle[]).map((name) => ({
  version: 1,
  name,
  categoryPattern: headings[name],
  categoryCase: ['Framed', 'Arcade', 'Index', 'Broadcast'].includes(name) ? 'UPPER CASE' : 'Original',
  channelPattern: patterns[name],
  channelCase: 'Original',
}))
const headerMatches = serverStyles
  .filter((s) => s.name !== 'Plain')
  .map((s) => nameMatcher(s.categoryPattern))
function headingBase(name: string) {
  for (const match of headerMatches) {
    const value = match.exec(name)?.[1]
    if (value) return value
  }
  return baseName(name)
}

function categoryIcon(name: string, access: Category['access']) {
  if (access === 'private') return '🔒'
  const first = name
    .trim()
    .toLowerCase()
    .split(/[\s_-]+/)[0]!
  if (['voice', 'audio', 'sprachkanäle', 'sprache', 'talk'].includes(first)) return '🔊'
  if (['community', 'gemeinschaft', 'treffpunkt'].includes(first)) return '👥'
  if (['study', 'lernen', 'schule', 'library'].includes(first)) return '📚'
  if (['ankommen', 'start', 'einstieg'].includes(first)) return '🧭'
  if (['studio', 'creator', 'kreativ'].includes(first)) return '🎨'
  return iconFor(name, access === 'announcements' ? 'announcement' : 'text')
}

export function checkedStyle(input: unknown) {
  const parsed = styleSchema.safeParse(input)
  if (parsed.success) return parsed.data
  const field = parsed.error.issues[0]?.path[0]
  if (field === 'name')
    throw new InputError('Use a style name of 1–48 characters without surrounding spaces.')
  if (field === 'categoryPattern' || field === 'channelPattern')
    throw new InputError(
      (field === 'categoryPattern' ? 'Category' : 'Channel') +
        ' pattern: include {name} once. Use {icon} and {n} at most once each. Keep it to one line within 100 characters.',
    )
  throw new InputError('Choose a supported server style file (version 1).')
}
export const styleFileLimit = 8192
export function parseStyle(source: string) {
  return checkedStyle(readJson(source, styleFileLimit, 'Style files must fit within 8 KiB.'))
}
export const styleLimit = 32
export function checkedLibrary(input: unknown): ServerStyle[] {
  if (!Array.isArray(input) || input.length > styleLimit) throw new InputError('Keep up to 32 saved styles.')
  const names = new Set<string>()
  return input.map((value) => {
    const item = checkedStyle(value)
    const key = item.name.normalize('NFC').toLowerCase()
    if (names.has(key)) throw new InputError('This name is already saved. Choose a new name.')
    names.add(key)
    return item
  })
}
export function parseLibrary(source: string) {
  return checkedLibrary(readJson(source, 128 * 1024, 'Style library is too large.'))
}

export interface StyleScope {
  ids: string[]
  categories: boolean
  channels: boolean
  replace: boolean
  previous?: ServerStyle
}
function unwrap(
  pattern: string,
  previous: string | undefined,
  fallback: (value: string) => string,
  digits = 2,
) {
  // For a previous custom pattern, require an explicit choice of the saved style.
  const matches = [...new Set([previous, pattern])]
    .filter((value): value is string => !!value && value.trim() !== patterns.Plain)
    .map((value) => nameMatcher(value, digits))
  return (name: string) => {
    for (const match of matches) {
      const label = match.exec(name)?.[1]
      if (label) return label
    }
    return fallback(name)
  }
}
export function reviewStyle(config: Config, input: ServerStyle, scope: StyleScope) {
  const style = checkedStyle(input)
  const previous = scope.previous && checkedStyle(scope.previous)
  const next = validate(config)
  const selected = new Set(scope.ids)
  if (
    selected.size !== scope.ids.length ||
    next.categories.filter((c) => selected.has(c.id)).length !== selected.size
  )
    throw new InputError('Select each existing category at most once.')
  const header = unwrap(style.categoryPattern, previous?.categoryPattern, headingBase)
  const longHeader =
    next.categories.length >= 100
      ? unwrap(style.categoryPattern, previous?.categoryPattern, headingBase, 3)
      : header
  const channel = unwrap(style.channelPattern, previous?.channelPattern, baseName)
  let categories = 0,
    channels = 0,
    collisions = 0
  function rename(item: { id: string; name: string }, label: () => string) {
    const before = item.name
    try {
      item.name = label()
    } catch {
      throw new InputError(
        'Check “' + before + '”. Its formatted name must fit on one line within 100 characters.',
      )
    }
    return before !== item.name
  }
  function countCollisions(items: { name: string }[], before: { name: string }[]) {
    const groups = new Map<string, boolean>()
    items.forEach((item, i) => {
      const key = item.name.trim().normalize('NFC').toLowerCase()
      const changed = item.name !== before[i]!.name
      if (groups.has(key) && (changed || groups.get(key))) collisions++
      groups.set(key, changed || !!groups.get(key))
    })
  }
  next.categories.forEach((cat, i) => {
    if (!selected.has(cat.id)) return
    if (scope.categories) {
      const label = scope.replace ? (i >= 99 ? longHeader : header)(cat.name) : cat.name
      if (
        rename(cat, () =>
          formatName(
            label,
            'text',
            {
              style: 'Custom',
              pattern: style.categoryPattern,
              letterCase: style.categoryCase,
              icon: categoryIcon(label, cat.access),
            },
            i + 1,
          ),
        )
      )
        categories++
    }
    if (!scope.channels) return
    cat.channels.forEach((ch, j) => {
      const label = scope.replace ? channel(ch.name) : ch.name
      if (
        rename(ch, () =>
          formatName(
            label,
            ch.type,
            { style: 'Custom', pattern: style.channelPattern, letterCase: style.channelCase },
            j + 1,
          ),
        )
      )
        channels++
    })
    countCollisions(cat.channels, config.categories[i]!.channels)
  })
  countCollisions(next.categories, config.categories)
  return { next: validate(next), categories, channels, collisions }
}
