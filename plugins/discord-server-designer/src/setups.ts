import { channelName, type NameStyle } from './channelDesign.ts'
import { legacy, validate } from './model.ts'
import { starter } from './projects.ts'

export const templates = ['Empty', 'Minimal', 'Community', 'Gaming', 'Creator', 'Study'] as const
export type Template = (typeof templates)[number]
export { channelName, styles, type NameStyle } from './channelDesign.ts'

const layouts = {
  Gaming: {
    group: 'Squad Hub',
    role: 'Player',
    text: ['general', 'looking-for-group', 'clips'],
    rooms: ['Lobby', 'Squad 01', 'Squad 02'],
  },
  Creator: {
    group: 'Studio',
    role: 'Subscriber',
    text: ['general', 'live-alerts', 'fan-art', 'feedback'],
    rooms: ['Hangout', 'Live Room'],
  },
  Study: {
    group: 'Study Hall',
    role: 'Student',
    text: ['general', 'schedule', 'resources', 'homework'],
    rooms: ['Library', 'Group Study'],
  },
}

export function setup(
  name: string,
  template: Template,
  style: NameStyle,
  localize: (text: string) => string = (value) => value,
) {
  const layout =
    template === 'Gaming' || template === 'Creator' || template === 'Study' ? layouts[template] : null
  const config = layout
    ? legacy(
        {
          roles: ['Moderator', layout.role],
          categories: [
            {
              name: 'Start Here',
              access: 'announcements',
              roles: ['Moderator'],
              text: ['welcome', 'rules', 'announcements'],
            },
            { name: layout.group, access: 'standard', text: layout.text },
            { name: 'Voice', access: 'standard', voice: layout.rooms },
            { name: 'Staff', access: 'private', roles: ['Moderator'], text: ['staff-chat'] },
          ],
        },
        name,
      )
    : starter(name, template)
  for (const role of config.roles) role.name = localize(role.name)
  for (const category of config.categories) {
    category.name = localize(category.name)
    for (const channel of category.channels) if (channel.topic) channel.topic = localize(channel.topic)
    if (style === 'Framed') category.name = '━━ ' + category.name.toUpperCase() + ' ━━'
    if (style === 'Symbols') category.name = '◇ ' + category.name
    category.channels.forEach((channel, i) => {
      channel.name = channelName(localize(channel.name), channel.type, style, i + 1)
    })
  }
  return validate(config)
}
