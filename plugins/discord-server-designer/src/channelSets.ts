import { formatName, ideaKey, type Format } from './channelDesign.ts'
import type { Category, Kind } from './model.ts'

interface ChannelSet {
  title: string
  names: string[]
  match?: RegExp
}

const byKind: Record<Kind, ChannelSet[]> = {
  text: [
    { title: 'Community', names: ['general', 'introductions', 'media', 'polls', 'giveaways'] },
    {
      title: 'Welcome',
      names: ['welcome', 'rules', 'announcements', 'verification', 'faq'],
      match: /start|info|arrival|welcome/,
    },
    {
      title: 'Gaming',
      names: ['looking-for-group', 'matches', 'tournaments', 'clips', 'highlights'],
      match: /game|gaming|squad|clan/,
    },
    {
      title: 'Support',
      names: ['faq', 'questions', 'tickets', 'bug-reports', 'feedback'],
      match: /support|help|hilfe/,
    },
    {
      title: 'Creator',
      names: ['live-alerts', 'stream-chat', 'clips', 'fan-art', 'feedback'],
      match: /studio|creator|stream/,
    },
    {
      title: 'Study',
      names: ['schedule', 'resources', 'homework-help', 'notes'],
      match: /study|school|learn|lern/,
    },
    { title: 'Events', names: ['events', 'schedule', 'polls', 'giveaways'], match: /event|calendar/ },
  ],
  voice: [
    { title: 'Lounge', names: ['Lounge', 'Music', 'Quiet Room', 'AFK'] },
    { title: 'Gaming', names: ['Lobby', 'Squad 01', 'Squad 02', 'Squad 03'], match: /gaming|game|squad/ },
    { title: 'Study', names: ['Co-working', 'Group Study', 'Quiet Room'], match: /study|school|learn|lern/ },
  ],
  forum: [
    { title: 'Feedback', names: ['suggestions', 'bug-reports', 'questions'] },
    { title: 'Showcase', names: ['guides', 'showcase', 'projects'], match: /creator|studio/ },
  ],
  announcement: [
    { title: 'News', names: ['announcements', 'events', 'updates'] },
    { title: 'Releases', names: ['release-notes', 'patch-notes', 'roadmap'], match: /dev|release/ },
  ],
  stage: [
    { title: 'Community', names: ['Town Hall', 'Community Night', 'Live Q&A'] },
    { title: 'Creator', names: ['Podcast', 'Interviews'], match: /creator|studio/ },
  ],
}

export function channelSets(kind: Kind, category: Category) {
  const options = [...byKind[kind]]
  const first = options.findIndex((item) => item.match?.test(category.name.toLowerCase()))
  if (first > 0) options.unshift(...options.splice(first, 1))
  if (category.access === 'private' && kind === 'text') {
    options.unshift({
      title: 'Staff',
      names: ['staff-chat', 'moderation', 'applications', 'planning', 'notes'],
    })
  }
  return options
}

// Keep typed lines intact and skip both existing labels and final formatted names.
export function missingIdeas(ideas: string[], input: string, category: Category, kind: Kind, format: Format) {
  const typed = input
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const occupied = new Set(category.channels.map((channel) => ideaKey(channel.name, format)))
  const result: string[] = []
  let index = category.channels.length
  function include(name: string, typed: boolean) {
    const key = ideaKey(name)
    if (!typed && occupied.has(key)) return
    const formatted = ideaKey(formatName(name, kind, format, index + 1))
    if (!typed && occupied.has(formatted)) return
    occupied.add(key)
    occupied.add(formatted)
    if (!typed) result.push(name)
    index++
  }
  for (const name of typed) include(name, true)
  for (const name of ideas) include(name, false)
  return result
}
