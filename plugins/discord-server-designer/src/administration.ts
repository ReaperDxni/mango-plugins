import { z } from 'zod'
import { readJson, SetupError } from '../engine/core/index.ts'
import { auditPermissions, compareRoleAccess, parsePermissions, parseThreads, type PermissionFixture, type ThreadScenario } from '../engine/core/permissions.ts'
import { createActivities, createApplications, parseCommunity, planVerification, planWelcome, serializeCommunity, type Community } from '../engine/community/index.ts'
import { createCasebook } from '../engine/moderation/index.ts'
import { createDesk } from '../engine/tickets/index.ts'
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
  const marker = readJson(await read(prefix + 'discord-designer.json'), 8192, 'Designer settings exceed 8 KB.')
  const enabled = z.object({ autoLink: z.literal(true), administration: options }).safeParse(marker)
  if (!enabled.success) throw new SetupError('Enable administration in discord-designer.json to use project settings.')
  return enabled.data.administration
}
async function readSamples(read: Workspace['read'], prefix: string, administration: Options): Promise<Samples> {
  const [permissions, threads] = await Promise.all([
    read(prefix + 'config/permissions.json'), read(prefix + 'config/threads.json'),
  ])
  return { fixture: parsePermissions(permissions), threads: parseThreads(threads), options: administration }
}
export async function readAdministration(workspace: Workspace, prefix: string) {
  const administration = await readOptions(workspace.read, prefix)
  const [community, samples] = await Promise.allSettled([
    workspace.read(prefix + 'config/community.json').then(text => ({ text, value: parseCommunity(text) })),
    readSamples(workspace.read, prefix, administration),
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
  read: Workspace['read'], write: (path: string, text: string) => Promise<void>,
) {
  const administration = await readOptions(read, prefix)
  const settings = parseCommunity(value)
  if (settings.verification) {
    const data = await readSamples(read, prefix, administration)
    const issue = verificationProblem(config, data, settings.verification.roleId)
    if (issue) throw new SetupError(issue)
  }
  const server = await read(prefix + 'config/server.json')
  const disk = loadFile(server)
  if (disk.legacy || format(disk.config) !== format(config))
    throw new SetupError('Review and sync the server design before saving community settings.')
  parseCommunity(expected)
  validateSettings(disk.config, settings)
  const path = prefix + 'config/community.json'
  if (await read(path) !== expected) throw new SetupError('Community file changed. Export your draft before reloading.')
  await write(path, value)
  if (await read(path) !== value) throw new SetupError('Save could not be verified. Check the community file.')
}

export function simulation(config: Config, data: Samples) {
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
  const cases = createCasebook(profiles)
  const tickets = createDesk(profiles, cases.muted)
  const activities = createActivities(profiles, cases.muted, () => cases.minute)
  const applications = createApplications(profiles, cases.muted)
  function current() {
    return { ...fixture, members: fixture.members.map(m => ({ ...m, timedOut: cases.muted(m.id) })) }
  }
  return { profiles, cases, tickets, activities, applications, current, threads, testerRoleId: options.testerRoleId }
}
export type Session = ReturnType<typeof simulation>
