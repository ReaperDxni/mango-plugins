import { OverwriteType, PermissionFlagsBits } from 'discord-api-types/v10'
import type { ChannelSettings, Snapshot } from '../engine/core/compare.ts'
import type { inventory } from '../engine/core/observation.ts'
import type { OfflineChange, OfflinePlan } from '../engine/core/reconcile.ts'
import type { reviewLinks } from './comparisonLinks.ts'

type Channel = Snapshot['channels'][number]

function permissions(mask: string) {
  let remaining = BigInt(mask)
  const names: string[] = []
  for (const [key, bit] of Object.entries(PermissionFlagsBits)) {
    if (remaining & bit) {
      names.push(key.replace(/([a-z])([A-Z])/g, '$1 $2'))
      remaining &= ~bit
    }
  }
  if (remaining) names.push('Unknown bits ' + remaining)
  return names.join(', ')
}

function settings(value: ChannelSettings, topicChanged = false) {
  const lines: string[] = []
  if (topicChanged || value.topic !== undefined) {
    lines.push('Topic' + (topicChanged ? ' changed' : '') + ' · ' +
      (value.topic === undefined ? 'Not set' : 'Content omitted'))
  }
  if (value.userLimit !== undefined) lines.push('User limit · ' + (value.userLimit || 'Unlimited'))
  if (value.slowmode !== undefined) lines.push('Slowmode · ' + value.slowmode + ' seconds')
  if (value.nsfw !== undefined) lines.push('Age restricted · ' + (value.nsfw ? 'Yes' : 'No'))
  return lines.join('\n') || 'Default settings'
}

// Keep names on one line even when a capture contains Unicode line or direction controls.
function singleLine(value: string) {
  return value.replace(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu, ' ')
}

// Code spans prevent links, images and HTML. The delimiter must exceed every embedded run.
function inline(value: string) {
  const text = singleLine(value)
  const delimiter = '`'.repeat(1 + Math.max(0, ...Array.from(text.matchAll(/`+/g), match => match[0].length)))
  return delimiter + ' ' + text + ' ' + delimiter
}

export function buildComparisonReport(plan: OfflinePlan, review: ReturnType<typeof reviewLinks>,
  items: ReturnType<typeof inventory>) {
  const draft = new Map(items.draft.map(item => [item.id, item]))
  const observed = new Map(items.observed.map(item => [item.id, item]))
  const draftLabel = (id: string) => singleLine(draft.get(id)?.name ?? 'Draft item') + ' · ' + id
  const capturedLabel = (id: string) => singleLine(observed.get(id)?.name ?? 'Captured item') + ' · ' + id

  function overrides(rules: Channel['permission_overwrites'] = [], dependencies: string[] = []) {
    const lines: string[] = []
    let omitted = false
    // Reconcile lists role dependencies in overwrite order, after the optional parent.
    const roles = dependencies.filter(id => draft.get(id)?.kind === 'role')
    let index = 0
    for (const rule of rules) {
      if (rule.type !== OverwriteType.Role && rule.id !== 'offline-bot') {
        omitted = true
        continue
      }
      let target = '@everyone'
      if (rule.id === 'offline-bot') target = 'Bot'
      else if (rule.id !== 'offline-guild') {
        const role = roles[index++]
        const name = role ? draft.get(role)?.name : observed.get(rule.id)?.name
        const identity = role && !observed.has(rule.id) ? 'Draft ID ' + role : 'Discord ID ' + rule.id
        target = singleLine(name ?? 'Role') + ' · ' + identity
      }
      const allow = permissions(rule.allow)
      const deny = permissions(rule.deny)
      lines.push([target, allow && 'Allow ' + allow, deny && 'Deny ' + deny].filter(Boolean).join(' · '))
    }
    if (omitted) lines.push('Member overrides omitted')
    return lines.join('\n') || 'No channel overrides'
  }

  function describe(change: OfflineChange, side: 'before' | 'after'): string {
    const value = change[side]
    switch (change.action) {
      case 'create': {
        if (side === 'before') return 'No linked item'
        const item = value as Channel
        const lines = [change.kind + ' · ' + singleLine(change.name)]
        const parent = draft.get(change.resourceId)?.parent
        if (parent) lines.push('Category · ' + draftLabel(parent))
        if (item.settings) lines.push(settings(item.settings))
        if (item.permission_overwrites) lines.push(overrides(item.permission_overwrites, change.dependsOn))
        return lines.join('\n')
      }
      case 'settings':
        return settings(value as ChannelSettings,
          (change.before as ChannelSettings).topic !== (change.after as ChannelSettings).topic)
      case 'move': {
        const category = value as { id: string, name: string, resourceId?: string } | null
        if (!category) return 'No category'
        if (side === 'after' && category.resourceId) return draftLabel(category.resourceId)
        return singleLine(category.name) + ' · ' + category.id
      }
      case 'permissions':
        return overrides(value as Channel['permission_overwrites'], side === 'after' ? change.dependsOn : [])
      case 'reorder':
        return (value as string[]).map(draftLabel).join(' → ')
      case 'rename':
      case 'conflict':
        if (Array.isArray(value)) return value.filter(id => typeof id === 'string').map(capturedLabel).join('\n')
        return typeof value === 'string' || typeof value === 'number' ? singleLine(String(value)) : 'Value omitted'
    }
  }

  const differences = plan.changes.map(change => ({
    action: change.action, kind: change.kind, name: change.name, resourceId: change.resourceId,
    risk: change.risk, reason: change.reason, before: describe(change, 'before'), after: describe(change, 'after'),
  }))
  const changes = differences.filter(change => change.action !== 'conflict')
  const conflicts = differences.filter(change => change.action === 'conflict')
  const openLinks = review.open.map(({ kind, name, id, suggestion }) => ({
    kind, name, resourceId: id, unconfirmedSuggestionId: suggestion ?? null,
  }))
  const preserved = plan.unmanaged.map(({ kind, name, id }) => ({ kind, name, id }))
  const summary = {
    differences: differences.length, changes: changes.length, conflicts: conflicts.length, blocked: plan.blocked,
    openLinks: openLinks.length, unconfirmedSuggestions: openLinks.filter(row => row.unconfirmedSuggestionId).length,
    confirmedLinks: review.confirmed.length, preserved: preserved.length,
  }
  const report = { kind: 'discord-comparison-report', version: 1, summary, changes, conflicts, openLinks, preserved }
  const lines = [
    '# Server comparison report', '', '## Summary', '',
    '- Differences from capture to draft · ' + summary.differences,
    '- Changes · ' + summary.changes,
    '- Conflicts · ' + summary.conflicts,
    '- Blocked · ' + (summary.blocked ? 'Yes' : 'No'),
    '- Open links · ' + summary.openLinks,
    '- Unconfirmed suggestions · ' + summary.unconfirmedSuggestions,
    '- Confirmed links · ' + summary.confirmedLinks,
    '- Preserved items · ' + summary.preserved,
  ]
  function section(title: string, rows: typeof differences) {
    lines.push('', '## ' + title, '')
    if (!rows.length) lines.push('None')
    for (const row of rows) {
      lines.push('### ' + row.action + ' · ' + row.kind + ' · ' + inline(row.name), '',
        '- Draft ID · ' + inline(row.resourceId), '- Risk · ' + row.risk, '- Reason · ' + inline(row.reason))
      for (const [label, value] of [['Before', row.before], ['After', row.after]] as const) {
        lines.push('- ' + label, ...value.split('\n').map(line => '  - ' + inline(line)))
      }
      lines.push('')
    }
  }
  section('Changes', changes)
  section('Conflicts', conflicts)
  lines.push('', '## Open links', '')
  if (!openLinks.length) lines.push('None')
  for (const row of openLinks) {
    lines.push('- ' + row.kind + ' · ' + inline(row.name) + ' · ' + inline(row.resourceId) +
      (row.unconfirmedSuggestionId ? ' · Unconfirmed suggestion · ' + inline(row.unconfirmedSuggestionId) : ' · No suggestion'))
  }
  lines.push('', '## Preserved items', '')
  if (!preserved.length) lines.push('None')
  for (const row of preserved) lines.push('- ' + row.kind + ' · ' + inline(row.name) + ' · ' + inline(row.id))
  return { markdown: lines.join('\n') + '\n', json: JSON.stringify(report, null, 2) + '\n' }
}
