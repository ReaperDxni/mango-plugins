import type { OfflineChange } from '../engine/core/reconcile.ts'

export type ComparisonFilters = {
  kind?: OfflineChange['kind']
  action?: OfflineChange['action'] | ''
  query?: string
}

type Count = { total: number, matched: number }

export function filterChanges(changes: readonly OfflineChange[], filters: ComparisonFilters = {}) {
  const query = filters.query?.trim().toLowerCase()
  const byKind: Record<string, Count> = {}
  const byAction: Record<string, Count> = {}

  const matches = changes.filter(change => {
    const kind = byKind[change.kind] ??= { total: 0, matched: 0 }
    const action = byAction[change.action] ??= { total: 0, matched: 0 }
    kind.total++
    action.total++
    if (filters.kind && change.kind !== filters.kind) return false
    if (filters.action && change.action !== filters.action) return false
    if (query) {
      const fields = [change.name, change.resourceId, change.reason]
      if (change.action === 'rename' && typeof change.before === 'string') fields.push(change.before)
      if (!fields.some(value => value.toLowerCase().includes(query))) return false
    }
    kind.matched++
    action.matched++
    return true
  })

  return { changes: matches, total: changes.length, matched: matches.length, byKind, byAction }
}
