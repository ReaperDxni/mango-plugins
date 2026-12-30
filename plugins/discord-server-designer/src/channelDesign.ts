import { InputError, type Kind, type Category } from './model.ts'

export const patterns = {
  Plain: '{name}',
  Symbols: '✦・{name}',
  Emoji: '{icon}┃{name}',
  Framed: '【{icon}】{name}',
  Orbit: '◦ {icon} ︱{name}',
  Arcade: '《 {name} 》',
  Garden: 'ꕤ・{name}',
  Studio: '╭ {icon} ─ {name}',
  Minimal: '│ {name}',
  Index: '{n} ﹒ {name}',
  Broadcast: '{name} · {icon}',
} as const
export type NameStyle = keyof typeof patterns
export const styles = Object.keys(patterns) as NameStyle[]
export const cases = [
  'Original',
  'kebab-case',
  'snake_case',
  'Title Case',
  'UPPER CASE',
  'lower case',
] as const
export interface Format {
  style: NameStyle | 'Custom'
  pattern?: string
  letterCase?: (typeof cases)[number]
  icon?: string
}
const fallback: Record<Kind, string> = {
  text: '💬',
  announcement: '📢',
  voice: '🔊',
  forum: '📚',
  stage: '🎙️',
}
const groups: [string, string][] = [
  ['👋', 'welcome willkommen hallo greetings'],
  ['📜', 'rules regeln guidelines'],
  ['📢', 'announcements news updates ankündigungen neuigkeiten'],
  ['🎮', 'looking-for-group gaming squad games spielen mitspieler-gesucht'],
  ['🎬', 'clips highlights videos'],
  ['🔒', 'staff-chat team-chat staff moderation'],
  ['📚', 'resources guides anleitungen wiki homework-help lernmaterial lernmaterialien'],
  ['📅', 'schedule events veranstaltungen termine kalender'],
  ['🎨', 'fan-art artwork creations galerie eure-werke'],
  ['🔴', 'live-alerts livestreams live live-meldungen'],
  ['✨', 'introductions vorstellung ideas ideen'],
  ['📷', 'media screenshots fotos medien'],
  ['📝', 'homework notes aufgaben hausaufgabenhilfe applications notizen bewerbungen hausaufgaben'],
  ['💡', 'feedback suggestions vorschläge'],
  ['🎫', 'tickets support hilfe help'],
  ['🛠️', 'bugs bug-reports fehlermeldungen fehler technik changelog'],
  ['🎁', 'giveaways gewinnspiele'],
  ['✅', 'verification verify verifizierung'],
  ['🎧', 'music musik radio'],
  ['☕', 'lounge café chill hangout kaffeerunde'],
  ['🗳️', 'polls umfragen'],
  ['🤖', 'bots bot-commands bot-befehle'],
  ['📌', 'faq info information infos'],
  ['⭐', 'showcase starboard'],
  ['🎙️', 'podcast town-hall interviews offenes-mikrofon'],
  ['🧭', 'start-here onboarding'],
  ['💤', 'afk quiet-room ruheraum'],
  ['🌱', 'garden harvest farming'],
  ['🏆', 'tournaments tournament rankings matches turniere partien'],
  ['🎲', 'games-night game-night match-making'],
  ['📋', 'roster planning roadmap projects'],
  ['📣', 'notices notices-only release-notes patch-notes versionshinweise änderungen'],
  ['🎥', 'recording stream streams stream-chat aufnahme'],
  ['🔎', 'questions troubleshooting fragen'],
  ['🎉', 'celebrations birthdays community-night'],
  ['👥', 'meeting meetings group-study co-working teams lobby lerngruppe zusammen-arbeiten'],
]
const icons = new Map(
  groups.flatMap(([icon, words]) => words.split(' ').map((word) => [word, icon] as const)),
)
export function iconFor(name: string, type: Kind) {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
  return icons.get(slug) ?? icons.get(slug.split('-')[0]!) ?? fallback[type]
}
export const channelIdeas: Record<Kind, string[]> = {
  text: [
    'general',
    'welcome',
    'rules',
    'introductions',
    'media',
    'bot-commands',
    'support',
    'giveaways',
    'polls',
    'music',
    'fan-art',
    'clips',
  ],
  voice: ['Lounge', 'Music', 'Squad 01', 'Squad 02', 'Co-working', 'Quiet Room', 'AFK'],
  forum: ['suggestions', 'bug-reports', 'guides', 'feedback', 'showcase', 'looking-for-group'],
  announcement: ['announcements', 'updates', 'events', 'changelog', 'live-alerts', 'news'],
  stage: ['Town Hall', 'Podcast', 'Interviews', 'Community Night', 'Live Q&A'],
}
export function suggestions(
  type: Kind,
  category?: Category,
  preferred: string[] = [],
  format?: Format,
  localize: (value: string) => string = (value) => value,
) {
  const label = category?.name.toLowerCase() ?? ''
  const priority =
    type !== 'text'
      ? []
      : category?.access === 'private'
        ? ['staff-chat', 'moderation', 'applications', 'notes']
        : /start|info|welcome|startseite/.test(label)
          ? ['welcome', 'rules', 'verification', 'faq']
          : /game|gaming|squad/.test(label)
            ? ['looking-for-group', 'clips', 'highlights', 'events']
            : /support|help|hilfe/.test(label)
              ? ['tickets', 'faq', 'bug-reports', 'feedback']
              : []
  const used = new Set(category?.channels.map((c) => ideaKey(c.name, format)))
  return [...new Set([...preferred, ...priority.map(localize), ...channelIdeas[type].map(localize)])].filter(
    (s) => !used.has(ideaKey(s)),
  )
}
// Match only known styles. A custom icon can be one compound emoji, e.g. a flag
// or a profession with a skin tone. Keep arbitrary user punctuation intact.
const pictograph = String.raw`\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?`
const emoji = String.raw`(?:${pictograph}(?:\u200D${pictograph})*|\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3)`
export function singleNamePattern(value: string) {
  return (
    value.length <= 100 &&
    value.split('{name}').length === 2 &&
    value.split('{icon}').length <= 2 &&
    value.split('{n}').length <= 2 &&
    !/[{}]/.test(value.replaceAll(/\{(name|icon|n)\}/g, ''))
  )
}
// Escape every literal, including punctuation in imported style files.
export function nameMatcher(pattern: string, digits = 2) {
  if (!singleNamePattern(pattern)) throw new InputError('Use each field at most once.')
  const source = pattern
    .trim()
    .split(/(\{\w+\})/)
    .map((piece) => {
      if (piece === '{icon}') return emoji
      // Do not consume a third digit from a name immediately following its number.
      if (piece === '{n}')
        return pattern.includes('{n}{name}') ? (digits === 3 ? '\\d{3}' : '\\d{2}') : '\\d{2,3}'
      if (piece === '{name}') return '(.+)'
      return piece.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    })
    .join('')
  return new RegExp('^' + source + '$', 'u')
}
const wrappers = styles
  .filter((style) => style !== 'Plain')
  .map((style) => ({ style, match: nameMatcher(patterns[style]) }))

function identify(name: string) {
  for (const wrapper of wrappers) {
    const label = wrapper.match.exec(name)?.[1]
    if (label) return { style: wrapper.style, label }
  }
  return { style: 'Plain' as const, label: name }
}
export function baseName(name: string, format?: Format) {
  const pattern = format?.style === 'Custom' && format.pattern
  if (pattern && pattern.trim() !== patterns.Plain && singleNamePattern(pattern)) {
    const label = nameMatcher(pattern).exec(name)?.[1]
    if (label) return label
  }
  return identify(name).label
}

export function categoryStyle(category: Category) {
  const counts = new Map<NameStyle, number>()
  for (const channel of category.channels) {
    const { style } = identify(channel.name)
    const count = (counts.get(style) ?? 0) + 1
    if (count > category.channels.length / 2) return style
    counts.set(style, count)
  }
  return 'Plain'
}

export function ideaKey(name: string, format?: Format) {
  return baseName(name, format)
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '-')
}

function titleWord(word: string) {
  if (/^(faq|afk|q&a|qa|lfg|pvp|pve)$/i.test(word)) return word.toUpperCase()
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
}

export function formatName(name: string, type: Kind, format: Format, index = 1) {
  const pattern = format.style === 'Custom' ? (format.pattern ?? '') : patterns[format.style]
  if (!pattern.includes('{name}') || /[{}]/.test(pattern.replaceAll(/\{(name|icon|n)\}/g, '')))
    throw new InputError('Include {name}. Other available fields are {icon} and {n}.')
  const words = name
    .trim()
    .split(/[\s_-]+/u)
    .filter(Boolean)
  const key = format.letterCase
  const label =
    key === 'kebab-case'
      ? words.join('-').toLowerCase()
      : key === 'snake_case'
        ? words.join('_').toLowerCase()
        : key === 'Title Case'
          ? words.map(titleWord).join(' ')
          : key === 'UPPER CASE'
            ? words.join(' ').toUpperCase()
            : key === 'lower case'
              ? words.join(' ').toLowerCase()
              : name
  const tokens: Record<string, string> = {
    name: label,
    icon: format.icon?.trim() || iconFor(name, type),
    n: String(index).padStart(2, '0'),
  }
  const result = pattern.replace(/\{(name|icon|n)\}/g, (_, field: string) => tokens[field]!).trim()
  if (!label.trim() || !result || result.length > 100 || /[\p{Cc}\p{Cs}]/u.test(result))
    throw new InputError('Use a name and format that fit on one line within 100 characters.')
  return result
}
export function channelName(name: string, type: Kind, style: NameStyle, index = 1) {
  return formatName(name, type, { style }, index)
}

export function createNames(input: string, category: Category, kind: Kind, format: Format) {
  const values = input
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
  const remaining = 50 - category.channels.length
  if (values.length > remaining)
    throw new InputError('Space for ' + remaining + ' more channels in this category.')
  const names = values.map((name, i) => formatName(name, kind, format, category.channels.length + i + 1))
  const existing = new Set(category.channels.map((c) => c.name.trim().toLowerCase()))
  const duplicates = names.filter((name) => {
    const key = name.toLowerCase()
    const seen = existing.has(key)
    existing.add(key)
    return seen
  })
  return { values, names, duplicates }
}
