import { legacy, validate, type Kind } from './model.ts'
import { starter } from './projects.ts'

export const templates = ['Empty', 'Minimal', 'Community', 'Gaming', 'Creator', 'Study'] as const
export type Template = typeof templates[number]
export const styles = ['Plain', 'Symbols', 'Emoji', 'Framed'] as const
export type NameStyle = typeof styles[number]

const icons: Record<Kind, string> = {
  text: '💬', announcement: '📢', voice: '🔊', forum: '📚', stage: '🎙️',
}
const special = new Map(Object.entries({
  welcome: '👋', rules: '📜', announcements: '📢', 'looking-for-group': '🎮',
  clips: '🎬', 'staff-chat': '🔒', resources: '📚', schedule: '📅', 'fan-art': '🎨',
  'live-alerts': '🔴', introductions: '✨', media: '📷', homework: '📝', feedback: '💡',
}))

export function channelName(name: string, type: Kind, style: NameStyle) {
  const icon = special.get(name.toLowerCase()) ?? icons[type]
  switch (style) {
    case 'Symbols': return '✦・' + name
    case 'Emoji': return icon + '┃' + name
    case 'Framed': return '【' + icon + '】' + name
    case 'Plain': return name
  }
}

const layouts = {
  Gaming: { group: 'Squad Hub', role: 'Player', text: ['general', 'looking-for-group', 'clips'], rooms: ['Lobby', 'Squad 01', 'Squad 02'] },
  Creator: { group: 'Studio', role: 'Subscriber', text: ['general', 'live-alerts', 'fan-art', 'feedback'], rooms: ['Hangout', 'Live Room'] },
  Study: { group: 'Study Hall', role: 'Student', text: ['general', 'schedule', 'resources', 'homework'], rooms: ['Library', 'Group Study'] },
}

export function setup(name: string, template: Template, style: NameStyle) {
  const layout = template === 'Gaming' || template === 'Creator' || template === 'Study' ? layouts[template] : null
  const config = layout ? legacy({
    roles: ['Moderator', layout.role],
    categories: [
      { name: 'Start Here', access: 'announcements', roles: ['Moderator'], text: ['welcome', 'rules', 'announcements'] },
      { name: layout.group, access: 'standard', text: layout.text },
      { name: 'Voice', access: 'standard', voice: layout.rooms },
      { name: 'Staff', access: 'private', roles: ['Moderator'], text: ['staff-chat'] },
    ],
  }, name) : starter(name, template)
  for (const category of config.categories) {
    if (style === 'Framed') category.name = '━━ ' + category.name.toUpperCase() + ' ━━'
    if (style === 'Symbols') category.name = '◇ ' + category.name
    for (const channel of category.channels) channel.name = channelName(channel.name, channel.type, style)
  }
  return validate(config)
}
