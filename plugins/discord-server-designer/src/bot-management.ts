import { parseBotConfig, parseBotMarker, type BotConfig } from '../engine/core/bot.ts'
import { checkBotDependencies } from '../engine/community/bot.ts'
import { destination, problem } from './administration.ts'
import { resolvePath, type Link, type Workspace } from './workspace.ts'

export type BotManagement =
  | { state: 'ready'; config: BotConfig; text: string; warnings: ReturnType<typeof checkBotDependencies> }
  | {
      state: 'not-enabled' | 'invalid-marker' | 'missing-config' | 'invalid-config' | 'invalid-dependency' | 'read-error'
      message: string
    }

export async function readBotManagement(
  workspace: Workspace | undefined, link: Link | undefined,
): Promise<BotManagement> {
  const disabled = { state: 'not-enabled', message: 'Bot management is not enabled for this project.' } as const
  const prefix = destination(workspace, link)
  if (!workspace || !link || link.legacy !== false || prefix === undefined) return disabled
  const root = workspace.root
  const current = () => workspace.root === root && link.legacy === false && destination(workspace, link) === prefix
  const inaccessible = { state: 'read-error', message: 'Could not read the linked project. Check file access and reload.' } as const
  try {
    resolvePath(root, link.path)
    const entries = await workspace.list(prefix.slice(0, -1))
    if (!current()) return disabled
    const markerEntry = entries.find(entry => entry.name === 'discord-designer.json')
    if (!markerEntry) return disabled
    if (markerEntry.isDir) return inaccessible
    const marker = await workspace.read(prefix + 'discord-designer.json')
    if (!current()) return disabled
    let options
    try {
      options = parseBotMarker(marker)
    } catch (error) {
      return { state: 'invalid-marker', message: 'Check discord-designer.json. ' + problem(error) }
    }
    if (!options) return disabled

    const files = entries.some(entry => entry.isDir && entry.name === 'config')
      ? await workspace.list(prefix + 'config') : []
    if (!current()) return disabled
    const read = (name: string) => {
      const file = files.find(entry => entry.name === name)
      if (file?.isDir) throw new Error('Expected a file.')
      if (file) return workspace.read(prefix + 'config/' + name)
    }
    const text = await read('bot.json')
    if (!current()) return disabled
    if (text === undefined)
      return { state: 'missing-config', message: 'Add a version 1 config/bot.json to the linked project.' }
    let config
    try {
      config = parseBotConfig(text)
    } catch (error) {
      return { state: 'invalid-config', message: 'Check config/bot.json. ' + problem(error) }
    }
    const [server, community, permissions, threads, messages] = await Promise.all([
      read('server.json'), read('community.json'), read('permissions.json'), read('threads.json'), read('messages.json'),
    ])
    if (!current()) return disabled
    try {
      const warnings = checkBotDependencies(config, options, { server, community, permissions, threads, messages })
      return { state: 'ready', config, text, warnings }
    } catch (error) {
      return { state: 'invalid-dependency', message: problem(error) }
    }
  } catch {
    return current() ? inaccessible : disabled
  }
}
