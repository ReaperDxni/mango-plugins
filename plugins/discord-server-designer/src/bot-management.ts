import { parseBotConfig, parseBotMarker, serializeBotConfig, type BotConfig } from '../engine/core/bot.ts'
import { checkBotDependencies } from '../engine/community/bot.ts'
import { destination, parseSamples, problem, type Samples } from './administration.ts'
import { resolvePath, type Link, type Workspace } from './workspace.ts'

export interface ReadyBotManagement {
  state: 'ready'
  config: BotConfig
  text: string
  warnings: ReturnType<typeof checkBotDependencies>
  verificationIssue?: string
}

export type BotManagement =
  | ReadyBotManagement
  | { state: 'invalid-dependency'; message: string; config: BotConfig }
  | { state: 'read-error'; message: string; optedIn: boolean; config?: BotConfig }
  | { state: 'not-enabled' | 'invalid-marker' | 'missing-config' | 'invalid-config'; message: string; config?: never }

export type BotDraftValidation =
  | ReadyBotManagement
  | { state: 'invalid-config' | 'invalid-dependency'; message: string }

// Use a fresh read before saving. Only the verification switch changes V1 dependencies.
export function validateBotDraft(saved: ReadyBotManagement, draft: BotConfig | string): BotDraftValidation {
  try {
    const config = parseBotConfig(typeof draft === 'string' ? draft : serializeBotConfig(draft))
    if (config.modules.verification && saved.verificationIssue)
      return { state: 'invalid-dependency', message: saved.verificationIssue }
    return { ...saved, config, text: serializeBotConfig(config) }
  } catch (error) {
    return { state: 'invalid-config', message: 'Check config/bot.json. ' + problem(error) }
  }
}

export async function readBotManagement(
  workspace: Workspace | undefined, link: Link | undefined,
  onSamples?: (samples: Samples) => void,
): Promise<BotManagement> {
  const disabled = { state: 'not-enabled', message: 'Bot management is not enabled for this project.' } as const
  const prefix = destination(workspace, link)
  if (!workspace || !link || link.legacy !== false || prefix === undefined) return disabled
  const root = workspace.root
  const current = () => workspace.root === root && link.legacy === false && destination(workspace, link) === prefix
  let optedIn = false
  let config: BotConfig | undefined
  const inaccessible = () => ({
    state: 'read-error', message: 'Could not read the linked project. Check file access and reload.', optedIn, config,
  } as const)
  try {
    resolvePath(root, link.path)
    const entries = await workspace.list(prefix.slice(0, -1))
    if (!current()) return disabled
    const markerEntry = entries.find(entry => entry.name === 'discord-designer.json')
    if (!markerEntry) return disabled
    if (markerEntry.isDir) return inaccessible()
    const marker = await workspace.read(prefix + 'discord-designer.json')
    if (!current()) return disabled
    let options
    try {
      options = parseBotMarker(marker)
    } catch (error) {
      return { state: 'invalid-marker', message: 'Check discord-designer.json. ' + problem(error) }
    }
    if (!options) return disabled
    optedIn = true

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
      const inputs = { server, community, permissions, threads, messages }
      // Check the stricter case first so drafts need no cached community or message content.
      const withRules = { ...config, modules: { ...config.modules, verification: true } }
      let warnings, verificationIssue
      try {
        warnings = checkBotDependencies(withRules, options, inputs)
      } catch (error) {
        if (config.modules.verification) throw error
        warnings = checkBotDependencies(config, options, inputs)
        verificationIssue = problem(error)
      }
      // Share the audited permission inputs without adding profiles to diagnostics.
      if (permissions !== undefined) onSamples?.(parseSamples(options, permissions, threads))
      return { state: 'ready', config, text, warnings, ...(verificationIssue && { verificationIssue }) }
    } catch (error) {
      return { state: 'invalid-dependency', message: problem(error), config }
    }
  } catch {
    return current() ? inaccessible() : disabled
  }
}
