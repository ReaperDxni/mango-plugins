import type { Bindings, inventory } from '../engine/core/observation.ts'

type Inventory = ReturnType<typeof inventory>
type Draft = Inventory['draft'][number]
type Pair = Bindings['links'][number]

export function reviewLinks(items: Inventory | undefined, links: readonly Pair[]) {
  const draft = new Map(items?.draft.map(item => [item.id, item]))
  const observed = new Map(items?.observed.map(item => [item.id, item]))
  const linked = new Set(links.map(pair => pair.resourceId))
  const used = new Set(links.map(pair => pair.discordId))
  const valid = new Map<string, string>()
  const stale = links.flatMap(({ resourceId, discordId }) => {
    const target = draft.get(resourceId)
    const actual = observed.get(discordId)
    if (target && actual && !actual.managed && target.kind === actual.kind) {
      valid.set(resourceId, discordId)
      return []
    }
    const reason = !target && !actual ? 'Missing from both draft and capture'
      : !target ? 'Missing from draft'
      : !actual ? 'Missing from capture'
      : actual.managed ? 'Managed by an integration' : 'Item types no longer match'
    return [{ resourceId, discordId, reason, draftName: target?.name, capturedName: actual?.name }]
  })

  const available = items?.observed.filter(item => !item.managed && !used.has(item.id)) ?? []
  const confirmed: (Draft & { link: string, suggestion: undefined })[] = []
  const open: (Draft & { link: undefined, suggestion: string | undefined })[] = []
  const claims = new Map<string, number>()
  for (const item of draft.values()) {
    const link = valid.get(item.id)
    if (link) confirmed.push({ ...item, link, suggestion: undefined })
    if (linked.has(item.id)) continue

    // An unlinked parent must never match an uncategorized channel.
    const parent = item.parent ? valid.get(item.parent) : ''
    const matches = available.filter(other => other.kind === item.kind && other.name === item.name &&
      other.parent === parent)
    for (const match of matches) claims.set(match.id, (claims.get(match.id) ?? 0) + 1)
    open.push({ ...item, link: undefined, suggestion: matches.length === 1 ? matches[0]?.id : undefined })
  }
  for (const row of open) {
    if (row.suggestion && claims.get(row.suggestion) !== 1) row.suggestion = undefined
  }
  return { open, confirmed, stale }
}

export function confirmSuggestions(items: Inventory | undefined, links: readonly Pair[], selected: readonly Pair[]) {
  // Review once so a new category link cannot enable further links in this batch.
  const { open } = reviewLinks(items, links)
  const next = [...links]
  for (const { id, suggestion } of open) {
    if (suggestion && selected.some(pair => pair.resourceId === id && pair.discordId === suggestion)) {
      next.push({ resourceId: id, discordId: suggestion })
    }
  }
  return next
}
