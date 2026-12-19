// Synced from discord-moderation/src/index.ts by sync-engine.mjs
import { z } from 'zod'
import { SetupError } from '../core/index.ts'

const reason = z.string().trim().min(1).max(500).regex(/^[^\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]+$/u)
const decision = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('warning'), reason }),
  z.strictObject({ type: z.literal('timeout'), reason, minutes: z.number().int().min(1).max(1440) }),
])
type Profile = { id: string, staff: boolean, rank: number, protected: boolean, timedOut: boolean }
export type RecordEntry = {
  id: number, actor: string, target: string, at: number, type: 'warning' | 'timeout',
  reason: string, expires: number | null, reversal?: { actor: string, reason: string, at: number },
}

// Exercises start at zero. A persistent caller can supply a transaction time in minutes.
export function createCasebook(members: Profile[], cases: RecordEntry[] = [], start = 0) {
  const roster = new Map(members.map(member => [member.id, { ...member }]))
  if (roster.size !== members.length) throw new SetupError('Duplicate moderation profile.')
  let minute = start

  function status(entry: RecordEntry) {
    if (entry.reversal) return 'revoked'
    return entry.expires !== null && entry.expires <= minute ? 'expired' : 'active'
  }
  function muted(id: string) {
    return !!roster.get(id)?.timedOut || cases.some(entry =>
      entry.target === id && entry.type === 'timeout' && status(entry) === 'active')
  }
  function staff(actor: string) {
    const member = roster.get(actor)
    if (!member?.staff || muted(actor)) throw new SetupError('Choose an active staff profile.')
    return member
  }
  function eligible(actor: string, target: string) {
    const moderator = staff(actor)
    const member = roster.get(target)
    return !!member && target !== actor && !member.staff && !member.protected && moderator.rank < member.rank
  }
  return {
    muted,
    get minute() { return minute },
    targets(actor: string) {
      staff(actor)
      return [...roster.keys()].filter(target => eligible(actor, target))
    },
    issue(actor: string, target: string, input: z.infer<typeof decision>) {
      if (!eligible(actor, target)) throw new SetupError('This profile cannot moderate the selected member.')
      const result = decision.safeParse(input)
      if (!result.success) throw new SetupError('Enter a reason (1–500 characters) and a valid duration for timeouts.')
      const action = result.data
      if (action.type === 'timeout' && muted(target)) throw new SetupError('This member already has a timeout.')
      const id = cases.length + 1
      cases.push({ id, actor, target, type: action.type, reason: action.reason, at: minute,
        expires: action.type === 'timeout' ? minute + action.minutes : null })
      return id
    },
    history(actor: string) {
      staff(actor)
      return cases.filter(entry => eligible(actor, entry.target))
        .map(entry => ({ ...structuredClone(entry), status: status(entry) })).reverse()
    },
    revoke(actor: string, id: number, explanation: string) {
      staff(actor)
      const entry = cases.find(entry => entry.id === id)
      if (!entry || !eligible(actor, entry.target) || status(entry) !== 'active') {
        throw new SetupError('Active case unavailable.')
      }
      const result = reason.safeParse(explanation)
      if (!result.success) throw new SetupError('Enter a reason for revocation (1–500 characters).')
      entry.reversal = { actor, reason: result.data, at: minute }
    },
    advance(actor: string, minutes: number) {
      staff(actor)
      if (!Number.isSafeInteger(minutes) || minutes < 1 || minutes > 1440) throw new SetupError('Invalid time step.')
      minute += minutes
    },
  }
}
