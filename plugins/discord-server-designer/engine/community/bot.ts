// Synced from discord-community/src/bot.ts by sync-engine.mjs
import { readJson, SetupError, v1Schema, type Config } from '../core/index.ts'
import { validateBotRoles, type BotAdministration, type BotConfig } from '../core/bot.ts'
import {
  compareRoleAccess, parsePermissions, parseThreads, type PermissionFixture, type ThreadScenario,
} from '../core/permissions.ts'
import { inspectSecurity, securityReport } from '../core/security.ts'
import { createMessageSession, inspectMessageDelivery, parseMessages, type Catalog } from './messages.ts'
import { onboardingChannels, parseCommunity, planVerification, planWelcome, restrictedRole, type Community } from './index.ts'

export function auditServer(config: Config, community: Community, fixture: PermissionFixture, threads: ThreadScenario[],
  catalog?: Catalog) {
  const onboarding = onboardingChannels(community)
  const { findings, coverage, assignments, newcomer, bot } = inspectSecurity(config, fixture, threads)
  const channels = new Map(config.categories.flatMap(category =>
    category.channels.map(channel => [channel.id, { channel, category }] as const)))
  for (const id of onboarding) {
    const target = channels.get(id)
    const permissions = newcomer.channels.find(channel => channel.channelId === id)?.permissions
    if (!target || target.category.access === 'private' || target.channel.nsfw
      || !['text', 'announcement'].includes(target.channel.type)
      || !permissions?.ViewChannel?.allowed || !permissions.ReadMessageHistory?.allowed) {
      findings.push({
        severity: 'high', code: 'ONBOARDING_CHANNEL_UNAVAILABLE', target: id, subjects: ['@everyone'],
        message: 'A welcome or rules reference is missing, unsuitable or unreadable for a new member.',
        recommendation: 'Use a public text or announcement channel with view and history access.',
      })
    }
  }

  const welcome = community.welcome.channelId
  const destination = bot.channels.find(channel => channel.channelId === welcome)
  if (destination && !destination.permissions.SendMessages?.allowed) {
    findings.push({
      severity: 'medium', code: 'WELCOME_SEND_BLOCKED', target: welcome, subjects: ['@bot'],
      message: 'The simulated bot cannot post the welcome message.',
      recommendation: 'Check ViewChannel and SendMessages for the bot in this channel before enabling delivery.',
    })
  }
  if (community.verification) {
    const { roleId } = community.verification
    const assignment = assignments.find(item => item.roleId === roleId)
    if (!assignment?.allowed) {
      findings.push({
        severity: 'high', code: 'VERIFICATION_ASSIGNMENT_BLOCKED', target: roleId, subjects: ['@bot'],
        message: assignment?.reason ?? 'The verification role is missing.',
        recommendation: 'Use an unmanaged member role below the bot and verify ManageRoles.',
      })
    }
    const role = fixture.roles.find(item => item.id === roleId)
    if (role) {
      const elevated = role.permissions.filter(p => ['Administrator', 'ManageRoles', 'ManageThreads'].includes(p))
      if (elevated.length) {
        findings.push({
          severity: 'critical', code: 'VERIFICATION_PRIVILEGE', target: roleId, subjects: elevated,
          message: 'The self-service verification role grants management permissions.',
          recommendation: 'Choose a member role without management permissions.',
        })
      }
      const impact = compareRoleAccess(config, fixture, null, roleId, threads)
      const sensitive = impact.changes.filter(change => change.review && change.scope !== 'guild')
      if (restrictedRole(config, roleId) || sensitive.length) {
        const targets = new Set(sensitive.map(change => change.scope + '/' + change.id))
        for (const category of config.categories) {
          if (category.access !== 'standard' && category.roles.includes(roleId)) targets.add('category/' + category.id)
        }
        findings.push({
          severity: 'high', code: 'VERIFICATION_RESTRICTED_ACCESS', target: roleId, subjects: [...targets],
          message: 'Verification would grant restricted access or the role appears in a restricted preset.',
          recommendation: 'Review private visibility, thread management and posting exceptions before selecting a role.',
        })
      }
    }
  }
  if (catalog) {
    for (const plan of inspectMessageDelivery(catalog, bot)) {
      if (plan.error !== undefined) {
        findings.push({
          severity: 'medium', code: 'MESSAGE_TARGET_INVALID', target: plan.id, subjects: [plan.threadId ?? plan.channelId],
          message: plan.error,
          recommendation: 'Review the draft destination and thread parent in config/messages.json.',
        })
        continue
      }
      // Existing checks already report welcome posting and requested thread replies.
      const checked = plan.threadId
        ? threads.some(t => t.id === plan.threadId && t.checkBotReply)
        : plan.channelId === welcome
      const blocked = plan.checks.filter(check => !check.allowed && (!checked || check.permission === 'EmbedLinks'))
      if (blocked.length) {
        findings.push({
          severity: 'medium', code: 'MESSAGE_SEND_BLOCKED', target: plan.id, subjects: [plan.threadId ?? plan.channelId],
          message: 'The simulated bot lacks ' + blocked.map(check => check.permission).join(' and ') + ' for this draft.',
          recommendation: 'Review posting, thread access and EmbedLinks in the message preview.',
        })
      }
      if (plan.wouldUnarchive && !checked) {
        findings.push({
          severity: 'low', code: 'MESSAGE_REOPENS_THREAD', target: plan.id, subjects: [plan.threadId!],
          message: 'Delivering this draft would reopen an archived thread.',
          recommendation: 'Review the thread state before replying.',
        })
      }
    }
  }
  return { ...securityReport(findings), coverage: { ...coverage, messages: catalog?.messages.length ?? 0 } }
}

type Dependencies = {
  server: string | undefined
  community: string | undefined
  permissions: string | undefined
  threads?: string
  messages?: string
}

function dependency<T>(name: keyof Dependencies, text: string | undefined, parse: (source: string) => T): T {
  if (text === undefined) throw new SetupError('Missing config/' + name + '.json.')
  try {
    return parse(text)
  } catch {
    throw new SetupError('Invalid config/' + name + '.json. Check the file format and references.')
  }
}

// The CLI and Designer evaluate the same saved inputs. Only delivery metadata leaves this check.
export function checkBotDependencies(config: BotConfig, administration: BotAdministration, files: Dependencies) {
  const layout = dependency('server', files.server, text =>
    v1Schema.parse(readJson(text, 1500000, 'JSON exceeds 1.5 MB.')))
  validateBotRoles(layout, administration)
  const community = dependency('community', files.community, parseCommunity)
  if (config.modules.verification && !community.verification) {
    throw new SetupError('Add a verification rule with a rules channel and member role in config/community.json or disable verification.')
  }
  const roleId = community.verification?.roleId
  if (roleId && (administration.staffRoleIds.includes(roleId) || roleId === administration.testerRoleId)) {
    throw new SetupError('Verification cannot assign staff or tester roles. Choose an ordinary member role in config/community.json.')
  }
  try {
    planVerification(layout, community, { bot: false, accepted: false, roleIds: [] })
    planWelcome(layout, community, { bot: false, displayName: 'Alex' })
  } catch {
    throw new SetupError('Check the welcome template, channels and verification role in config/community.json.')
  }

  const fixture = dependency('permissions', files.permissions, parsePermissions)
  const threads = files.threads === undefined ? [] : dependency('threads', files.threads, parseThreads)
  const catalog = files.messages === undefined ? undefined : dependency('messages', files.messages, parseMessages)
  let report
  try {
    report = auditServer(layout, community, fixture, threads, catalog)
  } catch {
    throw new SetupError('Check role, channel and profile references in config/permissions.json and config/threads.json.')
  }
  if (catalog) {
    try {
      const session = createMessageSession({ layout, community, fixture, threads, catalog })
      for (const draft of session.messages) {
        for (const profile of session.profiles) session.preview(draft.id, profile)
      }
    } catch {
      throw new SetupError('Check destinations, onboarding references and template limits for all profiles in config/messages.json.')
    }
  }
  return report.findings.filter(row => /^(WELCOME_|ONBOARDING_|VERIFICATION_|MESSAGE_|BOT_THREAD_)/.test(row.code))
    .map(({ code, target, message, recommendation }) => ({ code, target, message, recommendation }))
}
