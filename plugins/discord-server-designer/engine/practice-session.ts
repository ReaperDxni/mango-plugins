// Synced by sync-engine.mjs
import { readJson, SetupError, type BotConfig, type BotModuleId } from './core/index.ts'
import { createActivities, createApplications } from './community/index.ts'
import { createCasebook } from './moderation/index.ts'
import { createDesk } from './tickets/index.ts'

type Profile = Parameters<typeof createCasebook>[0][number] & { enrolled: boolean }
export const practiceByteLimit = 800_000
const actionLimit = 2000
const encoder = new TextEncoder()
const invalid = 'Invalid offline simulation. Check the file format and action history.'

class ModuleDisabled extends SetupError {}

export function requireModule(modules: BotConfig['modules'] | undefined, id: BotModuleId) {
  if (modules && !modules[id]) throw new ModuleDisabled('The ' + id + ' module is disabled in config/bot.json.')
}

// Always rebuild from the current roster. A file supplies inputs, never permissions
// or trusted outcomes. Only registered mutations can be replayed.
export function practiceSession(server: string, profiles: Profile[], source?: string, modules?: BotConfig['modules']) {
  const cases = createCasebook(profiles)
  const tickets = createDesk(profiles, cases.muted)
  const activities = createActivities(profiles, cases.muted, () => cases.minute)
  const applications = createApplications(profiles, cases.muted)
  const roster = profiles.map(p => [p.id, p.staff, p.enrolled, p.rank, p.protected, p.timedOut])
  const actions: unknown[][] = []
  const state = { version: 1, offline: true, server, roster, actions }
  const commands = new Map<string, (args: unknown[]) => void>()
  let bytes = encoder.encode(JSON.stringify(state)).length

  function record<A extends unknown[], R>(module: BotModuleId | null, name: string, arity: A['length'], fn: (...args: A) => R) {
    function run(...args: A) {
      if (module) requireModule(modules, module)
      const row = [name, ...args]
      const size = encoder.encode(JSON.stringify(row)).length + 1
      if (actions.length >= actionLimit || bytes + size > practiceByteLimit)
        throw new SetupError('Simulation full. Export your progress and start a new exercise.')
      const copy = structuredClone(row)
      const result = fn(...args)
      actions.push(copy)
      bytes += size
      return result
    }
    commands.set(name, args => {
      if (args.length !== arity) throw new SetupError(invalid)
      run(...args as A)
    })
    return run
  }

  tickets.open = record('tickets', 'ticket.open', 2, tickets.open)
  tickets.act = record('tickets', 'ticket.act', 3, tickets.act)
  cases.issue = record('moderation', 'case.issue', 3, cases.issue)
  cases.revoke = record('moderation', 'case.revoke', 3, cases.revoke)
  cases.advance = record(null, 'clock.advance', 2, cases.advance)
  activities.schedule = record('events', 'event.schedule', 2, activities.schedule)
  activities.register = record('events', 'event.register', 2, activities.register)
  activities.leave = record('events', 'event.leave', 2, activities.leave)
  activities.cancel = record('events', 'event.cancel', 2, activities.cancel)
  activities.ask = record('polls', 'poll.ask', 2, activities.ask)
  activities.vote = record('polls', 'poll.vote', 3, activities.vote)
  activities.close = record('polls', 'poll.close', 2, activities.close)
  applications.submit = record('playtesting', 'application.submit', 2, applications.submit)
  applications.withdraw = record('playtesting', 'application.withdraw', 2, applications.withdraw)
  applications.review = record('playtesting', 'application.review', 3, applications.review)

  if (source !== undefined) {
    const data = readJson(source, practiceByteLimit, 'Simulation file exceeds 800 KB.')
    if (!data || typeof data !== 'object' || Object.keys(data).length !== 5 ||
        !('version' in data) || data.version !== 1 || !('offline' in data) || data.offline !== true ||
        !('actions' in data) || !Array.isArray(data.actions) || data.actions.length > actionLimit ||
        !('server' in data) || !('roster' in data)) throw new SetupError(invalid)
    if (server !== data.server || JSON.stringify(roster) !== JSON.stringify(data.roster))
      throw new SetupError('This simulation belongs to a different server or profile setup.')
    for (const row of data.actions) {
      if (!Array.isArray(row) || typeof row[0] !== 'string') throw new SetupError(invalid)
      const command = commands.get(row[0])
      if (!command) throw new SetupError(invalid)
      try { command(row.slice(1)) }
      catch (error) {
        if (error instanceof ModuleDisabled) throw error
        throw new SetupError(invalid)
      }
    }
  }
  const progress = {
    get count() { return actions.length },
    serialize() { return JSON.stringify(state) },
  }
  return { cases, tickets, activities, applications, progress }
}
