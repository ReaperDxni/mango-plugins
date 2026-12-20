import { z } from 'zod'
import { readJson, SetupError } from '../engine/core/index.ts'
import { parseBotConfig, parseBotMarker, type BotConfig } from '../engine/core/bot.ts'
import { auditPermissions, compareRoleAccess, parsePermissions, parseThreads, type PermissionFixture, type ThreadScenario } from '../engine/core/permissions.ts'
import { parseCommunity, planVerification, planWelcome, serializeCommunity, type Community } from '../engine/community/index.ts'
import { practiceSession } from '../engine/practice-session.ts'
import { format, type Config } from './model.ts'
import { loadFile, type Link, type Workspace } from './workspace.ts'

const key = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const options = z.strictObject({ staffRoleIds: z.array(key).max(249), testerRoleId: key.optional() })
type Options = z.infer<typeof options>
export interface Samples {
  fixture: PermissionFixture
  threads: ThreadScenario[]
  options: Options
  demo?: boolean
}
export function problem(error: unknown) {
  return error instanceof SetupError ? error.message : 'Check the project files and try again.'
}
export function destination(workspace?: Workspace, link?: Link) {
  if (!workspace || !link || link.root !== workspace.root || link.legacy) return
  const wrapper = workspace.root.split(/[\\/]/).at(-1)
  if (link.path === 'config/server.json') return ''
  if (wrapper && link.path === wrapper + '/config/server.json') return wrapper + '/'
}
export function defaults(config: Config): Community {
  const channel = publicChannels(config)[0]
  return { version: 1, welcome: { channelId: channel?.id ?? '', template: 'Welcome to {server}, {member}!' } }
}
export function publicChannels(config: Config) {
  return config.categories.filter(c => c.access !== 'private').flatMap(c => c.channels)
    .filter(c => !c.nsfw && (c.type === 'text' || c.type === 'announcement'))
}
export function demo(config: Config): Samples {
  return {
    demo: true, options: { staffRoleIds: [] }, threads: [],
    fixture: {
      version: 1, everyone: ['ViewChannel', 'ReadMessageHistory', 'SendMessages', 'Connect', 'Speak'],
      roles: [{ id: '@bot', permissions: ['ManageRoles'] }, ...config.roles.map(({ id }) => ({ id, permissions: [] }))],
      members: ['visitor', 'member', 'staff'].map(id => ({ id, roleIds: [] })), overwrites: [],
    },
  }
}
async function readOptions(read: Workspace['read'], prefix: string) {
  const text = await read(prefix + 'discord-designer.json')
  const marker = readJson(text, 8192, 'Designer settings exceed 8 KB.')
  const enabled = z.object({ autoLink: z.literal(true), administration: options }).safeParse(marker)
  if (!enabled.success) throw new SetupError('Enable administration in discord-designer.json to use project settings.')
  return { administration: enabled.data.administration, text }
}
type SampleFiles = Pick<Workspace, 'read' | 'list'>
export function parseSamples(options: Options, permissions: string, threads?: string): Samples {
  return { options, fixture: parsePermissions(permissions), threads: threads === undefined ? [] : parseThreads(threads) }
}

async function readSamples(files: SampleFiles, prefix: string, administration: Options): Promise<Samples> {
  const folder = prefix + 'config'
  const [permissions, entries] = await Promise.all([
    files.read(folder + '/permissions.json'), files.list(folder),
  ])
  const entry = entries.find(file => file.name === 'threads.json')
  if (entry?.isDir) throw new SetupError('Expected config/threads.json to be a file.')
  return parseSamples(administration, permissions, entry ? await files.read(folder + '/threads.json') : undefined)
}
export async function readAdministrationSamples(workspace: Workspace, prefix: string) {
  const { administration } = await readOptions(workspace.read, prefix)
  return readSamples(workspace, prefix, administration)
}

export async function readAdministration(workspace: Workspace, prefix: string) {
  const { administration } = await readOptions(workspace.read, prefix)
  const [community, samples] = await Promise.allSettled([
    workspace.read(prefix + 'config/community.json').then(text => ({ text, value: parseCommunity(text) })),
    readSamples(workspace, prefix, administration),
  ])
  return { community, samples }
}
export function validateSettings(config: Config, settings: Community) {
  planWelcome(config, settings, { displayName: 'Member', bot: false })
  planVerification(config, settings, { accepted: true, bot: false, roleIds: [] })
  const value = serializeCommunity(settings)
  parseCommunity(value)
  return value
}
export function privilegedRole(data: Samples, id: string) {
  return data.options.staffRoleIds.includes(id) || data.options.testerRoleId === id ||
    !!data.fixture.roles.find(role => role.id === id)?.permissions.some(p =>
      p === 'Administrator' || p === 'ManageRoles' || p === 'ManageThreads')
}

// Evaluate the default newcomer without any sample member's personal overrides.
export function verificationProblem(config: Config, data: Samples, roleId: string) {
  if (privilegedRole(data, roleId)) return 'Choose a verification role without staff, tester or management privileges.'
  const impact = compareRoleAccess(config, data.fixture, null, roleId, data.threads)
  if (impact.changes.some(change => change.review))
    return 'Verification would grant restricted access. Check channel and thread overrides under Permissions.'
  if (!impact.assignment.allowed) return 'Verification role unavailable. ' + impact.assignment.reason + '.'
  return ''
}

export async function saveCommunity(
  prefix: string, value: string, expected: string, config: Config,
  files: SampleFiles, write: (path: string, text: string) => Promise<void>, current: () => boolean,
) {
  const { administration, text } = await readOptions(files.read, prefix)
  const settings = parseCommunity(value)
  if (!settings.verification && parseBotMarker(text)) {
    const saved = parseBotConfig(await files.read(prefix + 'config/bot.json'))
    if (saved.modules.verification)
      throw new SetupError('Disable verification in config/bot.json before removing its rule.')
  }
  if (settings.verification) {
    const data = await readSamples(files, prefix, administration)
    const issue = verificationProblem(config, data, settings.verification.roleId)
    if (issue) throw new SetupError(issue)
  }
  const server = await files.read(prefix + 'config/server.json')
  const disk = loadFile(server)
  if (disk.legacy || format(disk.config) !== format(config))
    throw new SetupError('Review and sync the server design before saving community settings.')
  parseCommunity(expected)
  validateSettings(disk.config, settings)
  const path = prefix + 'config/community.json'
  if (await files.read(path) !== expected) throw new SetupError('Community file changed. Export your draft before reloading.')
  // Check the review at the write boundary. A notification from our own write
  // may invalidate the review, but must never interrupt the read-back.
  if (!current()) throw new SetupError('Save cancelled. Review the settings again after the check.')
  await write(path, value)
  if (await files.read(path) !== value) throw new SetupError('Save could not be verified. Check the community file.')
}

export function simulation(config: Config, data: Samples, source?: string, modules?: BotConfig['modules']) {
  const { fixture, threads, options } = data
  const report = auditPermissions(config, fixture, threads)
  if (options.staffRoleIds.some(id => !report.hierarchy.includes(id)) ||
    (options.testerRoleId && !report.hierarchy.includes(options.testerRoleId)))
    throw new SetupError('Check staff and tester role IDs in discord-designer.json.')
  const profiles = fixture.members.map(member => ({
    id: member.id,
    enrolled: !!options.testerRoleId && member.roleIds.includes(options.testerRoleId),
    rank: data.demo && member.id === 'staff' ? -1 :
      Math.min(report.hierarchy.length, ...member.roleIds.map(id => report.hierarchy.indexOf(id))),
    protected: !!report.members.find(profile => profile.id === member.id)?.bypass,
    staff: data.demo ? member.id === 'staff' : member.roleIds.some(id => options.staffRoleIds.includes(id)),
    timedOut: !!member.timedOut,
  }))
  const session = practiceSession(config.server.name, profiles, source, modules)
  function current() {
    return { ...fixture, members: fixture.members.map(m => ({ ...m, timedOut: session.cases.muted(m.id) })) }
  }
  return { profiles, ...session, current, threads, testerRoleId: options.testerRoleId }
}
export type Session = ReturnType<typeof simulation>
