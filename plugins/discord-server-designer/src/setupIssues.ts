import type { Config } from './model.ts'
import { liveBlocker } from '../engine/core/compatibility.ts'

export function validSetupName(value: string, text = false) {
  return (
    value.length > 0 &&
    value.length <= 100 &&
    value === value.trim() &&
    (text ? /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value) : /^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u.test(value))
  )
}

export function setupIssues(layout: Config) {
  const blocker = liveBlocker(layout)
  if (!blocker) return []
  const issues: string[] = []
  if (!layout.categories.length) issues.push('Add a category.')
  function names(items: { name: string }[], label: string) {
    const seen = new Set<string>()
    for (const item of items) {
      const key = item.name.toLowerCase()
      if (seen.has(key)) issues.push(label + ' · Duplicate name “' + item.name + '”.')
      seen.add(key)
    }
  }
  names(layout.roles, 'Roles')
  names(layout.categories, 'Categories')
  for (const role of layout.roles)
    if (!validSetupName(role.name)) issues.push(role.name + ' · Use a plain role name.')
  for (const c of layout.categories) {
    if (!validSetupName(c.name)) issues.push(c.name + ' · Use a plain category name.')
    if (!c.channels.length) issues.push(c.name + ' · Add at least one channel.')
    if (c.access !== 'standard' && !c.roles.length) issues.push(c.name + ' · Assign at least one role.')
    names(c.channels, c.name)
    for (const ch of c.channels) {
      const reasons: string[] = []
      if (!['text', 'voice'].includes(ch.type)) reasons.push(ch.type + ' channels are offline only')
      if (ch.type === 'voice' && c.access === 'announcements')
        reasons.push('read-only categories require text channels')
      if (!validSetupName(ch.name, ch.type === 'text'))
        reasons.push(ch.type === 'text' ? 'use lowercase a–z, digits and hyphens' : 'use a plain name')
      if (ch.topic) reasons.push('topic')
      if (ch.nsfw) reasons.push('age restriction')
      if (ch.userLimit) reasons.push('user limit')
      if (ch.slowmode) reasons.push('slowmode')
      if (reasons.length) issues.push(c.name + ' / ' + ch.name + ' · ' + reasons.join(', '))
    }
  }
  return issues.length ? issues : [blocker]
}
