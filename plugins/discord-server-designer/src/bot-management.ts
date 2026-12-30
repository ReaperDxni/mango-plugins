import { parseBotConfig, parseBotMarker, serializeBotConfig, validateBotRoles, type BotConfig } from '../engine/core/bot.ts'
import { readJson, SetupError, v1Schema } from '../engine/core/index.ts'
import { auditPermissions } from '../engine/core/permissions.ts'
import { checkBotDependencies } from '../engine/community/bot.ts'
import { ccSettings, destination, parseSamples, problem, type Samples } from './administration.ts'
import { resolvePath, type Link, type Workspace } from './workspace.ts'

export interface ReadyBotManagement {
  state: 'ready'
  config: BotConfig
  path: string
  text: string
  warnings: ReturnType<typeof checkBotDependencies>
  verificationIssue?: string
  cc?: Samples['cc']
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
    if(saved.cc && saved.config.modules.playtesting!==config.modules.playtesting)
      return {state:'invalid-dependency',message:'Keep the archived Playtesting switch unchanged.'}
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
  onOptIn?: () => void,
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
    onOptIn?.()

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
    let invalid: BotManagement | undefined
    if (text === undefined) {
      invalid = { state: 'missing-config', message: 'Add a version 1 config/bot.json to the linked project.' }
    } else {
      try { config = parseBotConfig(text) }
      catch (error) { invalid = { state: 'invalid-config', message: 'Check config/bot.json. ' + problem(error) } }
    }
    if (invalid && !onSamples) return invalid
    // Permission checks remain available independently of module and message errors.
    const [server, permissions, threads] = await Promise.all([
      read('server.json'), read('permissions.json'), read('threads.json'),
    ])
    if (!current()) return disabled
    // CC retired Playtesting. A deleted tester role can remain in older markers.
    // Keep an existing role protected, and keep strict validation in legacy projects.
    if (server !== undefined && options.testerRoleId && files.some(file => file.name === 'extensions.json' && !file.isDir)) {
      const tester = options.testerRoleId
      try {
        const layout = v1Schema.parse(readJson(server, 1500000, 'JSON exceeds 1.5 MB.'))
        if (!layout.roles.some(role => role.id === tester)) options = { staffRoleIds: options.staffRoleIds }
      } catch {
        // Leave malformed layouts to the dependency check below.
      }
    }
    let roster:Samples|undefined
    if (permissions !== undefined && server !== undefined && onSamples) {
      try {
        const layout = v1Schema.parse(readJson(server, 1500000, 'JSON exceeds 1.5 MB.'))
        validateBotRoles(layout, options)
        const samples = parseSamples(options, permissions, threads)
        auditPermissions(layout, samples.fixture, samples.threads)
        roster=samples
        onSamples(samples)
      } catch {
        // Withhold invalid profiles. The dependency check below supplies the safe diagnostic.
      }
    }
    if (!config || text === undefined) return invalid ?? inaccessible()
    const [community, messages] = await Promise.all([
      read('community.json'), read('messages.json'),
    ])
    if (!current()) return disabled
    try {
      let cc:Samples['cc']
      const extensions=await read('extensions.json')
      if (extensions!==undefined) {
        const [panels,criteria]=await Promise.all([read('self-roles.json'),read('bug-triage.json')])
        if(!current()) return disabled
        cc=ccSettings(extensions,panels,criteria,community)
        if(roster && onSamples) onSamples({...roster,cc})
      }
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
      return { state: 'ready', ...(cc && {cc}), path: prefix + 'config/bot.json', config, text, warnings, ...(verificationIssue && { verificationIssue }) }
    } catch (error) {
      return { state: 'invalid-dependency', message: problem(error), config }
    }
  } catch {
    return current() ? inaccessible() : disabled
  }
}

// Once the host write starts, a rejection cannot prove that the file stayed unchanged.
export class UnverifiedBotWrite extends SetupError {
  constructor() {
    super('Could not verify the save. Check config/bot.json and the Git diff before retrying.')
  }
}

export async function saveBotManagement(
  workspace: Workspace, link: Link, value: string, expected: string, current: () => boolean,
  write: (path: string, value: string) => Promise<void>,
): Promise<void> {
  const root = workspace.root
  const prefix = destination(workspace, link)
  function checkLink() {
    if (prefix === undefined || workspace.root !== root || link.legacy !== false ||
      destination(workspace, link) !== prefix || !current())
      throw new SetupError('The linked project changed. Reload before reviewing again.')
  }
  checkLink()
  const saved = await readBotManagement(workspace, link)
  checkLink()
  if (saved.state !== 'ready') throw new SetupError(saved.message)
  const conflict = 'The module file changed. Reload and compare before saving.'
  if (saved.text !== expected) throw new SetupError(conflict)
  const draft = validateBotDraft(saved, value)
  if (draft.state !== 'ready') throw new SetupError(draft.message)
  if (draft.text !== value || serializeBotConfig(saved.config) === value)
    throw new SetupError('Review a changed, canonical version 1 module file before saving.')

  const path = saved.path
  // The host has no atomic compare-and-swap. Check the original bytes last.
  async function read() {
    try { return await workspace.read(path) }
    catch { throw new SetupError('Could not read config/bot.json. Check file access and reload.') }
  }
  if (await read() !== expected) throw new SetupError(conflict)
  checkLink()
  let written: string
  try {
    await write(path, value)
    checkLink()
    written = await read()
    checkLink()
  } catch {
    throw new UnverifiedBotWrite()
  }
  if (written !== value) throw new UnverifiedBotWrite()
}
