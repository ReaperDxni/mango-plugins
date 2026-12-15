/**
 * Mission Control: a board of every agent chat in every open project.
 *
 * Each card is one chat: its title, the agent and model behind it, the project (and branch) it works in, what it is
 * doing right now, and how long ago it last moved. The board groups cards by status, project or agent, and a card
 * opens its chat, stops it, or renames it. Chats that need a person are marked and counted on the tool strip, in the
 * titlebar and in a toast.
 *
 * Plain JavaScript, no build step. The helpers below the "pure" line touch nothing of Mango and are exported for the
 * tests in `main.test.mjs`; `activate` is the only part that needs the app.
 */

/* ------------------------------------------------------------------ pure */

/** Board columns in status mode, in the order a person wants to look at them. */
export const STATUS_COLUMNS = [
  { key: 'finished', title: 'Finished', hint: 'New results until you open the chat' },
  { key: 'running', title: 'Running', hint: 'An agent is working' },
  { key: 'waiting', title: 'Needs you', hint: 'Asking for an approval or an answer' },
  { key: 'queued', title: 'Queued', hint: 'Message sent, agent not started' },
  { key: 'working', title: 'Idle', hint: 'Turn finished, waiting for your next message' },
  { key: 'error', title: 'Failed', hint: 'The last run ended in an error' },
  { key: 'done', title: 'Done', hint: 'Marked done' },
]

/** How many chats the "Last used" group holds. */
export const RECENT_COUNT = 5

/** The groups of the Status view, for the View menu, with active work first. */
export const STATUS_GROUPS = [
  ...STATUS_COLUMNS.slice(0, 3),
  { key: 'recent', title: 'Last used', hint: 'Recent chats excluding running and completed work' },
  ...STATUS_COLUMNS.slice(3),
]

/** How urgent a status is, lowest first; orders cards inside a column. */
const URGENCY = { waiting: 0, error: 1, running: 2, queued: 3, working: 4, done: 5 }

export const AGENT_LABELS = {
  claude: 'Claude Code',
  codex: 'Codex',
  deepseek: 'DeepSeek',
  zai: 'GLM',
  kimi: 'Kimi',
  minimax: 'MiniMax',
  custom: 'Custom',
}

export function agentLabel(id) {
  return AGENT_LABELS[id] ?? String(id ?? 'Agent')
}

export function projectName(path) {
  if (!path) return 'No project'
  return String(path).split(/[\\/]/).filter(Boolean).pop() ?? path
}

/** The environment a remote project (`env://<host>/<instance>/<folder>`) lives in, or null for a local one. */
export function placeName(path) {
  const m = /^env:\/\/[^/]+\/([^/]+)/.exec(String(path ?? ''))
  return m ? m[1] : null
}

/** A project's name, with its environment for a remote one: `shop on dev`. */
export function projectLabel(path) {
  const place = placeName(path)
  return place ? `${projectName(path)} on ${place}` : projectName(path)
}

// Add just enough parent folders to tell same-named projects apart.
export function projectLabels(paths) {
  const labels = new Map(paths.map(path => [path, projectLabel(path)]))
  const folders = paths.map(path => String(path).split(/[\\/]/).filter(Boolean))
  for (let depth = 2; ; depth++) {
    const seen = new Set()
    const duplicates = new Set()
    for (const label of labels.values()) {
      if (seen.has(label)) duplicates.add(label)
      seen.add(label)
    }
    if (!duplicates.size || !folders.some(parts => parts.length >= depth)) return labels
    paths.forEach((path, i) => {
      if (duplicates.has(labels.get(path))) labels.set(path, folders[i].slice(-depth).join('/'))
    })
  }
}

function clip(text, max) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

/** A few words for "how long ago": `now`, `4m`, `3h`, `2d`. */
export function ago(then, now = Date.now()) {
  const s = Math.max(0, Math.round((now - then) / 1000))
  if (s < 10) return 'now'
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h`
  return `${Math.floor(h / 24)}d`
}

/**
 * One line on what a chat is doing: the pending approval or question, the tool running now, the last words of the
 * agent, or what the person last asked. Agent output is untrusted: this returns text, and the board only ever draws
 * it as text.
 */
export function activityOf(thread) {
  const messages = Array.isArray(thread?.messages) ? thread.messages : []
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]
    const parts = Array.isArray(message?.parts) ? message.parts : []
    if (message.role === 'user') {
      const text = parts.find(p => p.type === 'text')?.text
      return text ? `You: ${clip(text, 140)}` : ''
    }
    for (let j = parts.length - 1; j >= 0; j--) {
      const part = parts[j]
      if (part.type === 'approval' && part.state === 'pending') return `Approve: ${clip(part.command || part.title, 140)}`
      if (part.type === 'question' && part.state === 'pending') {
        return `Asks: ${clip(part.questions?.[0]?.question || part.title || part.message, 140)}`
      }
      if (part.type === 'tool' && part.status === 'running') {
        return clip(`${part.label || part.tool} ${part.target || ''}`, 140)
      }
      if (part.type === 'notice' && part.level === 'error') return clip(part.text, 140)
      if (part.type === 'text' && part.text?.trim()) return clip(part.text, 140)
      if (part.type === 'tool' && thread.status === 'running') return clip(`${part.label || part.tool} ${part.target || ''}`, 140)
    }
  }
  return ''
}


/** The label of a status, as a board group names it. */
export function statusLabel(status) {
  return STATUS_COLUMNS.find(c => c.key === status)?.title ?? String(status ?? '')
}

/** The approval a chat is waiting on, with where it sits in the chat, or null. */
export function pendingApproval(thread) {
  const messages = Array.isArray(thread?.messages) ? thread.messages : []
  for (let i = messages.length - 1; i >= 0; i--) {
    const parts = Array.isArray(messages[i]?.parts) ? messages[i].parts : []
    for (let j = parts.length - 1; j >= 0; j--) {
      const part = parts[j]
      if (part.type === 'approval' && part.state === 'pending') {
        return { messageId: messages[i].id, partIndex: j, command: String(part.command || part.title || '') }
      }
    }
  }
  return null
}


/**
 * The question a chat is waiting on, and whether the card can answer it by itself. Only a plain question qualifies:
 * one question, up to four options (and/or a typed answer), nothing secret, nothing picked several at a time, no
 * number format. Anything else is answered in its chat.
 */
export function pendingQuestion(thread) {
  const messages = Array.isArray(thread?.messages) ? thread.messages : []
  for (let i = messages.length - 1; i >= 0; i--) {
    const parts = Array.isArray(messages[i]?.parts) ? messages[i].parts : []
    for (let j = parts.length - 1; j >= 0; j--) {
      const part = parts[j]
      if (part.type !== 'question' || part.state !== 'pending') continue
      const questions = Array.isArray(part.questions) ? part.questions : []
      const q = questions[0]
      const options = (q?.options ?? []).map(o => ({ label: String(o.label), description: o.description ? String(o.description) : '' }))
      const inline =
        questions.length === 1 && !q.multiSelect && !q.secret && !q.format &&
        options.length <= 4 && (options.length > 0 || Boolean(q.freeText))
      return {
        messageId: messages[i].id,
        partIndex: j,
        text: String(q?.question ?? part.title ?? ''),
        options,
        freeText: Boolean(q?.freeText),
        placeholder: q?.placeholder ? String(q.placeholder) : '',
        inline,
      }
    }
  }
  return null
}

/** What a chat has used so far: tokens, and the cost when the agent's CLI reported one (null otherwise). */
export function usageOf(thread) {
  let input = 0
  let output = 0
  let cost = 0
  let hasCost = false
  for (const message of Array.isArray(thread?.messages) ? thread.messages : []) {
    const u = message?.usage
    if (!u) continue
    input += Number(u.input) || 0
    output += Number(u.output) || 0
    if (typeof u.costUsd === 'number') { cost += u.costUsd; hasCost = true }
  }
  return { tokens: input + output, costUsd: hasCost ? cost : null }
}

export function addUsage(a, b) {
  return {
    tokens: a.tokens + b.tokens,
    costUsd: a.costUsd == null && b.costUsd == null ? null : (a.costUsd ?? 0) + (b.costUsd ?? 0),
  }
}

export function formatTokens(n) {
  if (n < 1000) return String(Math.round(n))
  if (n < 1e6) return `${(n / 1000).toFixed(n < 10000 ? 1 : 0).replace(/\.0$/, '')}k`
  return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`
}

export function formatCost(usd) {
  if (usd == null) return ''
  if (usd > 0 && usd < 0.01) return '<$0.01'
  return `$${usd.toFixed(2)}`
}

/** "$0.42 · 38k tokens", or just the tokens when no cost was reported; '' when nothing was used. */
export function usageLine(usage) {
  if (!usage || usage.tokens <= 0) return ''
  return [formatCost(usage.costUsd), `${formatTokens(usage.tokens)} tokens`].filter(Boolean).join(' · ')
}

/** How full the chat's context window is, 0 to 100, or null when unknown. */
export function contextPct(thread) {
  const c = thread?.context
  if (!c || !c.max) return null
  return Math.max(0, Math.min(100, Math.round((c.used / c.max) * 100)))
}

/** A chat as plain text, for pasting into a standup or a message. */
export function summaryText(thread, usage) {
  const lines = [thread.title || 'Untitled chat']
  lines.push([projectLabel(thread.projectPath), thread.branch, agentLabel(thread.agent)].filter(Boolean).join(' · '))
  lines.push(`Status: ${statusLabel(boardStatus(thread))}`)
  const doing = activityOf(thread)
  if (doing) lines.push(`Doing: ${doing}`)
  const used = usageLine(usage)
  if (used) lines.push(`Used: ${used}`)
  return lines.join('\n')
}

export const SORTS = [
  ['urgency', 'Needs attention first'],
  ['recent', 'Latest activity'],
  ['title', 'Title'],
]

/** Whether a chat matches what the person typed in the search box (title, project, agent, branch). */
export function matchesQuery(thread, query) {
  const q = String(query ?? '').trim().toLowerCase()
  if (!q) return true
  const hay = [thread.title, projectName(thread.projectPath), placeName(thread.projectPath), agentLabel(thread.agent), thread.agent, thread.model, thread.branch]
  return hay.some(v => v && String(v).toLowerCase().includes(q))
}

// A successful turn returns to Working. Keep unread results separate from manually settled chats.
export function boardStatus(thread) {
  if (thread.archived || thread.seen || !['working', 'done'].includes(thread.status)) return thread.status
  const last = thread.messages?.findLast(m => !m.idle)
  if (last?.role === 'agent' && (last.outcome === 'done' || (!last.outcome && thread.seen === false))) return 'finished'
  return thread.status
}

function byUrgency(a, b) {
  const d = (URGENCY[a.thread.status] ?? 9) - (URGENCY[b.thread.status] ?? 9)
  return d !== 0 ? d : (b.thread.updatedAt ?? 0) - (a.thread.updatedAt ?? 0)
}

/** Unread results, then running chats, then pins and the chosen order within each tier. */
function comparator(sort, pinned) {
  const pins = new Set(pinned)
  const base =
    sort === 'recent' ? (a, b) => (b.thread.updatedAt ?? 0) - (a.thread.updatedAt ?? 0)
    : sort === 'title' ? (a, b) => String(a.thread.title ?? '').localeCompare(String(b.thread.title ?? ''))
    : byUrgency
  return (a, b) =>
    Number(b.status === 'finished') - Number(a.status === 'finished') ||
    Number(b.thread.status === 'running') - Number(a.thread.status === 'running') ||
    (Number(pins.has(b.thread.id)) - Number(pins.has(a.thread.id))) || base(a, b)
}

/**
 * Turn the chats into columns of cards.
 *   threads        every chat (archived ones too)
 *   groupBy        'status' | 'project' | 'agent'
 *   hiddenProjects project paths the person switched off
 *   query          search text
 *   showArchived   include archived chats
 *   hiddenGroups   keys of groups the person hid: they stay in the result, flagged `hidden`, so a menu can list them
 *   showSubagents  sub-agent chats get cards of their own; otherwise they fold into their parent's `children`
 *   openProjects   projects to give a column in project mode even when they have no chats yet
 */
export function buildBoard({
  threads,
  groupBy = 'status',
  hiddenProjects = [],
  query = '',
  showArchived = false,
  showSubagents = false,
  openProjects = [],
  pinned = [],
  sort = 'urgency',
  hiddenGroups = [],
}) {
  const hidden = new Set(hiddenProjects)
  const visible = (threads ?? []).filter(
    t => (showArchived || !t.archived) && !hidden.has(t.projectPath) && matchesQuery(t, query),
  )
  const ids = new Set(visible.map(t => t.id))

  const children = new Map()
  const cards = []
  for (const thread of visible) {
    const isChild = Boolean(thread.parentId) && ids.has(thread.parentId)
    if (isChild && !showSubagents) {
      if (!children.has(thread.parentId)) children.set(thread.parentId, [])
      children.get(thread.parentId).push(thread)
    } else {
      cards.push({ thread, status: boardStatus(thread), children: [] })
    }
  }
  for (const card of cards) card.children = children.get(card.thread.id) ?? []
  cards.sort(comparator(sort, pinned))

  let columns
  if (groupBy === 'project') {
    const paths = [...new Set([...openProjects.filter(p => !hidden.has(p)), ...cards.map(c => c.thread.projectPath)])]
    columns = paths.map(path => ({
      key: `project:${path}`,
      title: projectLabel(path),
      projectPath: path,
      cards: cards.filter(c => c.thread.projectPath === path),
    }))
  } else if (groupBy === 'agent') {
    const agents = [...new Set(cards.map(c => c.thread.agent))]
    columns = agents.map(agent => ({
      key: `agent:${agent}`,
      title: agentLabel(agent),
      agent,
      cards: cards.filter(c => c.thread.agent === agent),
    }))
  } else {
    // "Last used": recent chats outside Running and Done. They stay in their status group too.
    const recent = cards
      .filter(c => !['finished', 'running', 'done'].includes(c.status))
      .sort((a, b) => (b.thread.updatedAt ?? 0) - (a.thread.updatedAt ?? 0))
      .slice(0, RECENT_COUNT)
    columns = STATUS_GROUPS.map(col => ({
      key: `status:${col.key}`,
      title: col.title,
      hint: col.hint,
      status: col.key,
      cards: col.key === 'recent' ? recent : cards.filter(c => c.status === col.key),
    })).filter(col => col.cards.length > 0)
  }
  const hiddenKeys = new Set(hiddenGroups)
  for (const col of columns) col.hidden = hiddenKeys.has(col.key)
  return columns
}

/** Counts for the titlebar and the tool strip, over every chat that is not archived. */
export function tally(threads) {
  const out = { total: 0, running: 0, waiting: 0, queued: 0, error: 0 }
  for (const t of threads ?? []) {
    if (t.archived) continue
    // A sub-agent is part of its parent's card, so it is not a chat of its own in the total.
    if (!t.parentId) out.total++
    if (t.status in out) out[t.status]++
  }
  return out
}

/** One quiet line for the top of the board: only what is happening. */
export function summary(sum, costUsd = null) {
  const parts = []
  if (sum.running) parts.push(`${sum.running} running`)
  if (sum.queued) parts.push(`${sum.queued} queued`)
  if (sum.waiting) parts.push(`${sum.waiting} ${sum.waiting === 1 ? 'needs' : 'need'} you`)
  if (sum.error) parts.push(`${sum.error} failed`)
  const base = parts.length ? parts.join(' · ') : sum.total ? 'All quiet' : ''
  return costUsd > 0 && base ? `${base} · ${formatCost(costUsd)}` : base
}

/* ------------------------------------------------------------------ styles */

const CSS = `
.mc { display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--bg-canvas); color: var(--fg); font-family: var(--font-ui); }
.mc-top { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); padding: var(--space-5) var(--space-6) var(--space-3); }
.mc-title { font-size: var(--text-xl); font-weight: 600; letter-spacing: -0.01em; }
.mc-sum { font-size: var(--text-sm); color: var(--fg-subtle); }
.mc-spacer { flex: 1; }
.mc-seg { display: inline-flex; gap: 2px; padding: 2px; background: var(--bg-inset); border-radius: var(--radius-sm); }
.mc-seg button { background: transparent; color: var(--fg-subtle); border: 0; border-radius: var(--radius-xs); padding: 3px 10px; font: inherit; font-size: var(--text-sm); cursor: pointer; }
.mc-seg button:hover { color: var(--fg); }
.mc-seg button[aria-pressed="true"] { background: var(--bg-active); color: var(--fg); }
.mc-search { background: var(--bg-inset); color: var(--fg); border: 1px solid transparent; border-radius: var(--radius-sm); padding: 4px 10px; font: inherit; font-size: var(--text-sm); width: 180px; }
.mc-search:focus { outline: none; border-color: var(--accent-line); }
.mc-text-btn { background: none; border: 0; padding: 0; font: inherit; font-size: var(--text-sm); color: var(--fg-subtle); cursor: pointer; }
.mc-text-btn:hover, .mc-text-btn[aria-pressed="true"] { color: var(--fg); }
.mc-chips { display: flex; flex-wrap: wrap; gap: var(--space-2); padding: 0 var(--space-6) var(--space-2); align-items: center; }
.mc-chip { display: inline-flex; align-items: center; gap: 6px; background: transparent; color: var(--fg-muted); border: 0; border-radius: var(--radius-pill); padding: 2px 10px 2px 4px; font: inherit; font-size: var(--text-xs); cursor: pointer; }
.mc-chip[aria-pressed="false"] { opacity: 0.4; }
.mc-chip:hover { background: var(--bg-hover); }
.mc-board { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: var(--space-8); padding: var(--space-3) var(--space-6) var(--space-8); overflow: auto; }
.mc-group-head { display: flex; align-items: center; gap: var(--space-2); margin-bottom: var(--space-3); font-size: var(--text-sm); font-weight: 500; color: var(--fg-subtle); }
.mc-group-head .mc-count { color: var(--fg-faint); }
.mc-pip { width: 7px; height: 7px; border-radius: 50%; background: var(--ripe-idle); }
.mc-group[data-status="recent"] .mc-pip { background: var(--accent); }
.mc-group[data-status="waiting"] .mc-pip { background: var(--ripe-waiting); }
.mc-group[data-status="running"] .mc-pip { background: var(--ripe-running); }
.mc-group[data-status="queued"] .mc-pip { background: var(--ripe-queued); }
.mc-group[data-status="error"] .mc-pip { background: var(--ripe-error); }
.mc-group[data-status="finished"] .mc-pip, .mc-group[data-status="done"] .mc-pip { background: var(--ripe-done); }
.mc-heading { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.mc-hide, .mc-stop, .mc-pin { display: inline-flex; flex: none; transition: opacity var(--dur-fast); }
@media (hover: hover) {
  .mc-hide, .mc-stop, .mc-pin:not(.is-pinned) { opacity: 0; pointer-events: none; }
  .mc-group-head:is(:hover, :focus-within) .mc-hide,
  .mc-card:is(:hover, :focus-within) :is(.mc-stop, .mc-pin) { opacity: 1; pointer-events: auto; }
}
.mc button { white-space: nowrap; }
.mc-group, .mc-card, .mc-chip { min-width: 0; }
.mc-chip { max-width: 100%; }
.mc-chip span.mc-heading { min-width: 0; }
.mc-group-head { min-height: 22px; }
.mc-group-head .mc-count { font-variant-numeric: tabular-nums; background: var(--bg-inset); border-radius: var(--radius-pill); padding: 1px 7px; }
.mc-card[data-status="running"] { box-shadow: inset 3px 0 var(--ripe-running); }
.mc-card:active { background: var(--bg-active); }
.mc-compact .mc-card { padding: var(--space-2) var(--space-3); }
.mc-compact .mc-doing { -webkit-line-clamp: 1; }
.mc-compact .mc-board { gap: var(--space-4); }
.mc-compact .mc-cards { grid-template-columns: repeat(auto-fill, minmax(min(240px, 100%), 1fr)); gap: var(--space-2); }
.mc-card[data-status="finished"] { box-shadow: inset 3px 0 var(--ripe-done); }
.mc-finished { color: var(--ripe-done-fg); font-weight: 700; }
.mc-details, .mc-project { display: flex; align-items: center; gap: 6px; min-width: 0; }
.mc-details { gap: var(--space-3); margin-block: 2px; }
.mc-project { max-width: 65%; font-size: var(--text-sm); font-weight: 600; }
.mc-details .mc-meta { flex: 1; min-width: 0; }
.mc-toolbar .mc-chip { background: var(--bg-inset); padding: 5px 10px; font-size: var(--text-sm); opacity: 1; }
.mc-toolbar .mc-chip:hover { background: var(--bg-hover); }
.mc-toolbar .mc-chip[aria-pressed="true"] { background: var(--bg-active); color: var(--fg); }
.mc-restore { color: var(--fg-subtle); font-size: var(--text-xs); }
.mc-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(280px, 100%), 1fr)); gap: var(--space-3); }
.mc-empty { font-size: var(--text-sm); color: var(--fg-faint); }
.mc-card { position: relative; display: flex; flex-direction: column; gap: var(--space-1); background: var(--bg-panel); border-radius: var(--radius-lg); padding: var(--space-4); cursor: pointer; color: inherit; font: inherit; transition: background var(--dur-fast); }
.mc-card:hover { background: var(--bg-raised); }
.mc-card:focus-visible { outline: 2px solid var(--accent-line); outline-offset: 1px; }
.mc-card[data-status="waiting"] { box-shadow: inset 3px 0 0 var(--ripe-waiting); }
.mc-card[data-status="error"] { box-shadow: inset 3px 0 0 var(--ripe-error); }
.mc-card-top { display: flex; align-items: center; gap: var(--space-2); }
.mc-card-title { flex: 1; min-width: 0; font-size: var(--text-md); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mc-time { font-size: var(--text-xs); color: var(--fg-faint); }
.mc-meta { font-size: var(--text-xs); color: var(--fg-subtle); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mc-doing { margin-top: var(--space-1); font-size: var(--text-sm); color: var(--fg-muted); line-height: var(--leading-tight); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.mc-card[data-status="waiting"] .mc-doing { color: var(--ripe-waiting-fg); }
.mc-card[data-status="error"] .mc-doing { color: var(--ripe-error-fg); }
.mc-sub { margin-top: var(--space-1); font-size: var(--text-xs); color: var(--fg-faint); }
.mc-pin.is-pinned button { color: var(--accent-ink); }
.mc-pin svg { width: 13px; height: 13px; }
.mc-recon { margin-top: var(--space-1); font-size: var(--text-xs); color: var(--ripe-waiting-fg); }
.mc-usage { display: flex; align-items: center; gap: var(--space-2); margin-top: var(--space-1); font-size: var(--text-xs); color: var(--fg-faint); }
.mc-ctx { height: 3px; border-radius: 2px; background: var(--line-soft); overflow: hidden; margin-top: var(--space-2); }
.mc-ctx > i { display: block; height: 100%; background: var(--fg-faint); border-radius: 2px; }
.mc-ctx[data-high="true"] > i { background: var(--ripe-waiting); }
.mc-options { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-top: var(--space-2); }
.mc-reply { flex: 1; min-width: 120px; background: var(--bg-inset); color: var(--fg); border: 1px solid transparent; border-radius: var(--radius-sm); padding: 4px 10px; font: inherit; font-size: var(--text-sm); }
.mc-reply:focus { outline: none; border-color: var(--accent-line); }
.mc-actions { display: flex; gap: var(--space-2); margin-top: var(--space-2); }
.mc-none { display: flex; flex-direction: column; align-items: center; justify-content: center; flex: 1; gap: var(--space-3); color: var(--fg-subtle); font-size: var(--text-md); }
`

/* ------------------------------------------------------------------ plugin */

export function filterCards(columns, pinned, focus) {
  const pins = new Set(pinned)
  const unique = new Map()
  for (const col of columns) {
    for (const card of col.cards) unique.set(card.thread.id, card.thread)
  }
  const filters = [
    ['all', 'All chats', () => true],
    ['finished', 'Finished', t => boardStatus(t) === 'finished'],
    ['running', 'Running', t => t.status === 'running'],
    ['waiting', 'Needs you', t => t.status === 'waiting'],
    ['queued', 'Queued', t => t.status === 'queued'],
    ['error', 'Failed', t => t.status === 'error'],
    ['pinned', 'Pinned', t => pins.has(t.id)],
  ]
  const chats = [...unique.values()]
  const counts = filters.map(([key, label, match]) => [key, label, chats.filter(match).length])
  if (focus === 'all') return { counts, shown: columns }
  const match = filters.find(([key]) => key === focus)[2]
  const seen = new Set()
  // Prefer the actual status section over Last used when both are visible.
  const shown = [...columns.filter(c => c.status !== 'recent'), ...columns.filter(c => c.status === 'recent')]
    .map(col => ({ ...col, cards: col.cards.filter(({ thread }) => {
      if (!match(thread) || seen.has(thread.id)) return false
      seen.add(thread.id)
      return true
    }) }))
    .filter(col => col.cards.length)
  return { counts, shown }
}

// Tauri reports physical coordinates. Mango accepts logical window bounds.
export function otherDisplay(current, monitors) {
  if (!current) return null
  const target = monitors.find(m => m.position.x !== current.position.x || m.position.y !== current.position.y)
  if (!target) return null
  const { position, size } = target.workArea ?? target
  const scale = target.scaleFactor || 1
  const w = size.width / scale
  const h = size.height / scale
  if (w < 640 || h < 480) return null
  const width = Math.min(880, Math.floor(w))
  const height = Math.min(820, Math.floor(h))
  return {
    x: Math.round(position.x / scale + (w - width) / 2),
    y: Math.round(position.y / scale + (h - height) / 2),
    width, height,
  }
}

export async function openChat(mango, id, secondScreen) {
  const windows = mango.stores?.byId?.('windows')
  if (secondScreen && windows?.openChatWindow && mango.backend?.call && !mango.stores.threads?.isBusyChat?.(id)) {
    try {
      const [current, monitors] = await Promise.all([
        mango.backend.call('plugin:window|current_monitor', {}),
        mango.backend.call('plugin:window|available_monitors', {}),
      ])
      const place = otherDisplay(current, monitors)
      if (place) {
        await windows.openChatWindow(id, place)
        return
      }
    } catch (error) {
      mango.log.warn('Opening chat in this window instead', error)
    }
  }
  mango.chat.show(id)
}

export function activate(mango) {
  const { defineComponent, h, ref, computed, onMounted, onUnmounted } = mango.vue
  const { Button, IconButton, Icon, ThreadDot, ProjectBadge } = mango.ui.components

  mango.theme.addStyles(CSS)

  /** The person's own view choices; kept across restarts. Settings supply the first values. */
  const view = ref({
    groupBy: mango.settings.get('groupBy') || 'status',
    hiddenProjects: [],
    hiddenGroups: [],
    showSummary: true,
    compact: false,
    secondScreen: true,
    sort: 'urgency',
    query: '',
    showArchived: false,
    ...(mango.storage.get('view') ?? {}),
  })
  const patch = changes => {
    view.value = { ...view.value, ...changes }
    mango.storage.set('view', { ...view.value, query: '' })
  }
  mango.settings.onChange((key, value) => {
    if (key === 'groupBy') patch({ groupBy: value })
  })

  const threads = () => mango.chat.list()

  /** Pinned chats, by id; kept across restarts. */
  const pinned = ref(mango.storage.get('pinned') ?? [])
  const togglePin = id => {
    pinned.value = pinned.value.includes(id) ? pinned.value.filter(p => p !== id) : [...pinned.value, id]
    mango.storage.set('pinned', pinned.value)
  }

  /** Token and cost totals per chat, summed on each draw: a turn's usage arrives after its message does. */
  const usageFor = usageOf
  const totalUsage = (thread, children = []) => children.reduce((sum, c) => addUsage(sum, usageFor(c)), usageFor(thread))

  // Reaching into Mango's stores has no stability promise: use what is there, and nothing when it moved.
  const liveOf = id => mango.stores?.threads?.live?.[id]
  const canDecide = () => typeof mango.stores?.threads?.resolveApproval === 'function'
  const canAnswer = () => typeof mango.stores?.threads?.answerQuestion === 'function'

  /* ---- the board */

  const Board = defineComponent({
    setup() {
      // Relative times ("4m") need a clock; the chats themselves are reactive on their own.
      const now = ref(Date.now())
      let timer
      onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 5000) })
      onUnmounted(() => clearInterval(timer))

      const projectPaths = computed(() => [...new Set([...mango.workspace.openProjects(), ...threads().map(t => t.projectPath)])])
      const labels = computed(() => projectLabels(projectPaths.value))
      const columns = computed(() =>
        buildBoard({
          threads: threads(),
          groupBy: view.value.groupBy,
          hiddenProjects: view.value.hiddenProjects,
          query: view.value.query,
          showArchived: view.value.showArchived,
          showSubagents: Boolean(mango.settings.get('showSubagents')),
          openProjects: mango.workspace.openProjects(),
          pinned: pinned.value,
          sort: view.value.sort,
          hiddenGroups: view.value.hiddenGroups,
        }),
      )
      const focus = ref('all')
      const visible = computed(() => columns.value.filter(c => !c.hidden))
      const dashboard = computed(() => filterCards(visible.value, pinned.value, focus.value))
      const opening = new Set()
      const open = async id => {
        if (opening.has(id)) return
        opening.add(id)
        try {
          await openChat(mango, id, view.value.secondScreen)
        } finally {
          opening.delete(id)
        }
      }

      const stop = thread => mango.chat.stop(thread.id)
      const rename = async thread => {
        const title = await mango.ui.prompt({ title: 'Rename chat', value: thread.title })
        if (title && title.trim()) mango.chat.rename(thread.id, title.trim())
      }
      const newChat = projectPath => {
        const path = projectPath ?? mango.workspace.activeProject()
        if (!path) return mango.ui.toast({ title: 'Open a project first', kind: 'warning' })
        mango.chat.create({ projectPath: path })
      }
      const decide = (thread, approval, allow) => {
        try {
          mango.stores.threads.resolveApproval(thread.id, approval.messageId, approval.partIndex, allow)
        } catch (error) {
          mango.log.warn('Could not answer the approval from the board:', error)
          mango.chat.show(thread.id)
        }
      }

      const answer = (thread, question, text) => {
        const value = String(text ?? '').trim()
        if (!value) return
        try {
          mango.stores.threads.answerQuestion(thread.id, question.messageId, question.partIndex, [[value]])
        } catch (error) {
          mango.log.warn('Could not answer the question from the board:', error)
          mango.chat.show(thread.id)
        }
      }

      const copySummary = async (thread, usage) => {
        try {
          await navigator.clipboard.writeText(summaryText(thread, usage))
          mango.ui.toast({ title: 'Summary copied', kind: 'success', timeout: 2500 })
        } catch {
          mango.ui.toast({ title: 'Could not copy', kind: 'error' })
        }
      }

      const cardMenu = (event, thread, usage) => {
        event.preventDefault()
        const live = thread.status === 'running' || thread.status === 'queued'
        const isPinned = pinned.value.includes(thread.id)
        void mango.ui.contextMenu({ x: event.clientX, y: event.clientY }, [
          { label: 'Open chat', icon: 'external-link', onSelect: () => open(thread.id) },
          { label: 'Open here', onSelect: () => mango.chat.show(thread.id) },
          { label: 'Stop', icon: 'square', disabled: !live, onSelect: () => stop(thread) },
          { label: 'Rename', icon: 'pencil', onSelect: () => rename(thread) },
          { label: isPinned ? 'Unpin' : 'Pin to top', icon: 'pin', divider: true, onSelect: () => togglePin(thread.id) },
          { label: 'Copy summary', icon: 'clipboard-copy', onSelect: () => copySummary(thread, usage) },
        ])
      }

      const card = ({ thread, children, status }) => {
        const live = thread.status === 'running' || thread.status === 'queued'
        const isPinned = pinned.value.includes(thread.id)
        const doing = activityOf(thread)
        const working = children.filter(c => c.status === 'running').length
        const meta = [agentLabel(thread.agent), thread.branch].filter(Boolean).join(' · ')
        const approval = thread.status === 'waiting' && canDecide() ? pendingApproval(thread) : null
        const question = thread.status === 'waiting' && !approval && canAnswer() ? pendingQuestion(thread) : null
        const reconnecting = Boolean(liveOf(thread.id)?.reconnecting)
        const usage = totalUsage(thread, children)
        const used = mango.settings.get('showUsage') ? usageLine(usage) : ''
        const pct = mango.settings.get('showUsage') ? contextPct(thread) : null
        return h('div', {
          key: thread.id, class: 'mc-card', role: 'button', tabindex: 0, 'data-status': status,
          'aria-label': `${thread.title || 'Untitled chat'}, ${labels.value.get(thread.projectPath)}, ${statusLabel(status)}`,
          onClick: e => e.shiftKey ? mango.chat.show(thread.id) : open(thread.id),
          onContextmenu: e => cardMenu(e, thread, usage),
        }, [
          h('div', { class: 'mc-card-top' }, [
            status === 'finished'
              ? h('span', { class: 'mc-finished', title: 'Finished' }, '✓')
              : h(ThreadDot, { threadId: thread.id }),
            h('div', { class: 'mc-card-title', title: thread.title }, thread.title || 'Untitled chat'),
            h('span', { class: ['mc-pin', isPinned && 'is-pinned'] },
              h(IconButton, { label: isPinned ? 'Unpin' : 'Pin', active: isPinned, size: 'sm',
                onClick: e => { e.stopPropagation(); togglePin(thread.id) },
              }, () => h(Icon, { icon: 'pin' }))),
            h('span', { class: 'mc-time' }, ago(thread.updatedAt ?? 0, now.value)),
            live
              ? h('span', { class: 'mc-stop' }, h(IconButton, { label: 'Stop', size: 'sm', onClick: e => { e.stopPropagation(); stop(thread) } }, () => h(Icon, { icon: 'square' })))
              : null,
          ]),
          h('div', { class: 'mc-details' }, [
            h('span', { class: 'mc-project', title: thread.projectPath }, [
              h(ProjectBadge, { path: thread.projectPath, size: 'sm' }),
              h('span', { class: 'mc-heading' }, labels.value.get(thread.projectPath)),
            ]),
            h('span', { class: 'mc-meta', title: [meta, thread.model].filter(Boolean).join(' · ') }, meta),
          ]),
          reconnecting ? h('div', { class: 'mc-recon' }, 'Connection lost. The run goes on; reconnecting…') : null,
          doing ? h('div', { class: 'mc-doing', title: approval?.command || undefined }, doing) : null,
          approval
            ? h('div', { class: 'mc-actions' }, [
                h(Button, { variant: 'primary', size: 'sm', onClick: e => { e.stopPropagation(); decide(thread, approval, true) } }, () => 'Allow'),
                h(Button, { variant: 'secondary', size: 'sm', onClick: e => { e.stopPropagation(); decide(thread, approval, false) } }, () => 'Deny'),
              ])
            : null,
          question?.inline
            ? h('div', { class: 'mc-options', onClick: e => e.stopPropagation() }, [
                ...question.options.map(option =>
                  h(Button, { variant: 'secondary', size: 'sm', title: option.description || undefined, onClick: e => { e.stopPropagation(); answer(thread, question, option.label) } }, () => option.label)),
                question.freeText
                  ? h('input', {
                      class: 'mc-reply', type: 'text', placeholder: question.placeholder || (question.options.length ? 'Other…' : 'Type an answer'),
                      'aria-label': 'Your answer',
                      onKeydown: e => {
                        e.stopPropagation()
                        if (e.key === 'Enter') { e.preventDefault(); answer(thread, question, e.target.value) }
                      },
                    })
                  : null,
              ])
            : null,
          children.length
            ? h('div', { class: 'mc-sub' }, `${children.length} sub-agent${children.length === 1 ? '' : 's'}${working ? ` · ${working} running` : ''}`)
            : null,
          used ? h('div', { class: 'mc-usage' }, used) : null,
          pct != null
            ? h('div', { class: 'mc-ctx', 'data-high': String(pct >= 80), title: `Context ${pct}% full` }, h('i', { style: { width: `${pct}%` } }))
            : null,
        ])
      }

      /** Arrow keys move between cards, Enter opens one, `/` jumps to the filter. */
      const onKey = e => {
        const root = e.currentTarget
        if (e.key === '/' && !(e.target instanceof HTMLInputElement)) {
          e.preventDefault()
          root.querySelector('.mc-search')?.focus()
          return
        }
        if (e.target.classList.contains('mc-search') && e.key === 'Enter') {
          root.querySelector('.mc-card')?.focus()
          return
        }
        const card = e.target
        if (!(card instanceof HTMLElement) || !card.classList.contains('mc-card')) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          card.click()
          return
        }
        if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return
        e.preventDefault()
        const cards = [...root.querySelectorAll('.mc-card')]
        const at = cards.indexOf(card)
        let next
        if (e.key === 'ArrowRight') next = cards[at + 1]
        else if (e.key === 'ArrowLeft') next = cards[at - 1]
        else {
          const from = card.getBoundingClientRect()
          const down = e.key === 'ArrowDown'
          next = cards
            .map(c => ({ c, r: c.getBoundingClientRect() }))
            .filter(({ r }) => (down ? r.top > from.top + 4 : r.top < from.top - 4))
            .sort((a, b) => Math.abs(a.r.top - from.top) - Math.abs(b.r.top - from.top) || Math.abs(a.r.left - from.left) - Math.abs(b.r.left - from.left))[0]?.c
        }
        next?.focus()
        next?.scrollIntoView({ block: 'nearest' })
      }

      const group = col =>
        h('section', { class: 'mc-group', 'data-status': col.status ?? '', key: col.key }, [
          h('header', { class: 'mc-group-head' }, [
            col.projectPath ? h(ProjectBadge, { path: col.projectPath, size: 'sm' }) : h('span', { class: 'mc-pip' }),
            h('span', { class: 'mc-heading', title: col.projectPath || col.title }, labels.value.get(col.projectPath) ?? col.title),
            h('span', { class: 'mc-count' }, String(col.cards.length)),
            col.projectPath
              ? h(IconButton, { label: 'New chat in this project', size: 'sm', onClick: () => newChat(col.projectPath) }, () => h(Icon, { icon: 'plus' }))
              : null,
            h('span', { class: 'mc-hide' }, h(IconButton, { label: `Hide ${col.title}`, size: 'sm', onClick: () => toggleGroup(col.key) }, () => h(Icon, { icon: 'eye-off' }))),
          ]),
          col.cards.length
            ? h('div', { class: 'mc-cards' }, col.cards.map(card))
            : h('div', { class: 'mc-empty' }, 'No chats yet.'),
        ])

      const toggleGroup = key => {
        const hidden = view.value.hiddenGroups
        patch({ hiddenGroups: hidden.includes(key) ? hidden.filter(k => k !== key) : [...hidden, key] })
      }

      const viewMenu = e => {
        const showUsage = Boolean(mango.settings.get('showUsage'))
        void mango.ui.contextMenu(e.currentTarget, [
          { label: 'Open chats on another display', checked: view.value.secondScreen, onSelect: () => patch({ secondScreen: !view.value.secondScreen }) },
          { label: 'Compact cards', group: 'Show', checked: view.value.compact, onSelect: () => patch({ compact: !view.value.compact }) },
          { label: 'Summary line', checked: view.value.showSummary, onSelect: () => patch({ showSummary: !view.value.showSummary }) },
          { label: 'Tokens and cost on cards', checked: showUsage, onSelect: () => mango.settings.set('showUsage', !showUsage) },
          { label: 'Archived chats', checked: view.value.showArchived, onSelect: () => patch({ showArchived: !view.value.showArchived }) },
        ])
      }

      const seg = (options, current, onPick) =>
        h('div', { class: 'mc-seg', role: 'group' }, options.map(([value, label]) =>
          h('button', { type: 'button', 'aria-pressed': String(current === value), onClick: () => onPick(value) }, label)))

      return () => {
        const all = threads()
        const sum = tally(all)
        const projects = projectPaths.value
        const empty = !all.length
        const archivedOnly = !view.value.showArchived && all.every(t => t.archived)
        const { shown, counts } = dashboard.value
        const clearFilters = () => {
          focus.value = 'all'
          patch({ query: '', hiddenProjects: [] })
        }
        const reset = () => {
          focus.value = 'all'
          const prefix = view.value.groupBy + ':'
          patch({ query: '', hiddenProjects: [], hiddenGroups: view.value.hiddenGroups.filter(k => !k.startsWith(prefix)) })
        }
        const [, focusLabel, focusCount] = counts.find(([key]) => key === focus.value)
        const hidden = columns.value.filter(c => c.hidden)
        const selected = projects.filter(path => !view.value.hiddenProjects.includes(path))
        const projectFilter = selected.length !== projects.length
        const hasFilters = projectFilter || focus.value !== 'all' || view.value.query
        const projectMenu = e => mango.ui.contextMenu(e.currentTarget, [
          { label: 'All projects', checked: !projectFilter, onSelect: () => patch({ hiddenProjects: [] }) },
          ...projects.map(path => ({
            label: labels.value.get(path), checked: projectFilter && selected.length === 1 && selected.includes(path),
            onSelect: () => patch({ hiddenProjects: projects.filter(p => p !== path) }),
          })),
        ])
        const filterMenu = e => mango.ui.contextMenu(e.currentTarget, counts.map(([key, label, count]) => ({
          label: `${label} · ${count}`, checked: focus.value === key, onSelect: () => { focus.value = key },
        })))
        const costTotal = all.filter(t => !t.archived).reduce((n, t) => addUsage(n, usageFor(t)), { tokens: 0, costUsd: null }).costUsd

        return h('div', { class: ['mc', view.value.compact && 'mc-compact'], onKeydown: onKey }, [
          h('div', { class: 'mc-top' }, [
            h('div', { class: 'mc-title' }, 'Mission Control'),
            view.value.showSummary
              ? h('div', { class: 'mc-sum', title: costTotal != null ? 'Total used by the chats on the board, as the agents report it' : undefined }, summary(sum, mango.settings.get('showUsage') ? costTotal : null))
              : null,
            h('div', { class: 'mc-spacer' }),
            h('button', { type: 'button', class: 'mc-text-btn', onClick: viewMenu }, 'Display'),
            h('button', {
              type: 'button', class: 'mc-text-btn',
              onClick: e => void mango.ui.contextMenu(e.currentTarget, SORTS.map(([value, label]) => ({
                label, checked: view.value.sort === value, onSelect: () => patch({ sort: value }),
              }))),
            }, `Sort: ${SORTS.find(([v]) => v === view.value.sort)?.[1] ?? 'Needs attention first'}`),
            seg([['status', 'Status'], ['project', 'Project'], ['agent', 'Agent']], view.value.groupBy, v => patch({ groupBy: v })),
            h('input', {
              class: 'mc-search', type: 'search', placeholder: 'Filter  /', 'aria-label': 'Filter chats', value: view.value.query,
              onInput: e => { view.value = { ...view.value, query: e.target.value } },
            }),
            h(Button, { variant: 'primary', size: 'sm', onClick: () => newChat() }, () => [h(Icon, { icon: 'plus' }), 'New chat']),
          ]),
          h('div', { class: 'mc-chips mc-toolbar' }, [
            projects.length > 1 || projectFilter
              ? h('button', { type: 'button', class: 'mc-chip', 'aria-pressed': String(projectFilter), onClick: projectMenu }, [
                  projectFilter && selected.length === 1 ? h(ProjectBadge, { path: selected[0], size: 'sm' }) : null,
                  h('span', { class: 'mc-heading' }, !projectFilter ? 'All projects' : selected.length === 1 ? labels.value.get(selected[0]) : `${selected.length} projects`),
                  '⌄',
                ])
              : null,
            h('button', { type: 'button', class: 'mc-chip', 'aria-pressed': String(focus.value !== 'all'), onClick: filterMenu },
              `${focusLabel} · ${focusCount}  ⌄`),
            hasFilters ? h('button', { type: 'button', class: 'mc-text-btn', onClick: clearFilters }, 'Clear filters') : null,
          ]),
          hidden.length ? h('div', { class: 'mc-chips mc-restore' }, [
            'Hidden',
            ...hidden.map(col => h('button', {
              type: 'button', class: 'mc-chip', key: col.key, onClick: () => toggleGroup(col.key),
              'aria-label': `Show ${col.title}`,
            }, [h(Icon, { icon: 'plus' }), h('span', { class: 'mc-heading' }, labels.value.get(col.projectPath) ?? col.title)])),
          ]) : null,
          empty
            ? h('div', { class: 'mc-none' }, [
                h('div', {}, 'No chats yet. Start one and it shows up here.'),
                h(Button, { variant: 'primary', onClick: () => newChat() }, () => 'New chat'),
              ])
            : shown.length === 0
              ? h('div', { class: 'mc-none' }, [
                  archivedOnly ? 'All chats are archived.' : 'No chats match.',
                  archivedOnly
                    ? h(Button, { variant: 'secondary', onClick: () => patch({ showArchived: true }) }, () => 'Show archived chats')
                    : h(Button, { variant: 'secondary', onClick: reset }, () => 'Reset filters and show groups'),
                ])
              : h('div', { class: 'mc-board' }, shown.map(group)),
        ])
      }
    },
  })

  mango.ui.tabs.register({
    id: 'board',
    icon: 'layout-dashboard',
    header: 'none',
    restore: true,
    view: { component: Board },
  })

  const openBoard = () => {
    if (!mango.workspace.activeProject()) {
      mango.ui.toast({ title: 'Open a project first', body: 'Mission Control opens as a tab of a project.', kind: 'warning' })
      return
    }
    mango.ui.tabs.open('board', { title: 'Mission Control', key: 'main' })
  }

  /* ---- ways in */

  mango.commands.register({ id: 'open', title: 'Open Mission Control', icon: 'layout-dashboard', keywords: 'agents board chats dashboard', run: openBoard })
  mango.shortcuts.register({ id: 'open', label: 'Open Mission Control', key: 'Mod+Shift+M', run: openBoard })
  mango.ui.navItems.register({
    id: 'board',
    title: 'Mission Control',
    icon: 'layout-dashboard',
    shortcut: 'open',
    badge: () => tally(threads()).waiting || null,
    active: () => mango.ui.tabs.active()?.viewId === 'board',
    run: openBoard,
  })
  mango.ui.statusItems.register({
    id: 'summary',
    location: 'titlebar',
    icon: 'layout-dashboard',
    text: () => {
      const t = tally(threads())
      if (t.waiting) return `${t.waiting} need you`
      return t.running ? `${t.running} running` : t.queued ? `${t.queued} queued` : ''
    },
    tooltip: () => {
      const t = tally(threads())
      return `${t.running} running, ${t.queued} queued, ${t.waiting} need you, ${t.error} failed. Open Mission Control.`
    },
    onClick: openBoard,
    when: () => tally(threads()).total > 0,
  })
  mango.chat.slashCommands.register({
    name: 'mission',
    description: 'Open Mission Control',
    run: () => { openBoard() },
  })

  /* ---- telling the person */

  const tell = (threadId, kind, title, body) => {
    const thread = mango.chat.get(threadId)
    if (!thread) return
    // The chat in front of the person already says it.
    if (mango.chat.active()?.id === threadId && document.hasFocus()) return
    const label = `${thread.title || 'A chat'} · ${projectLabel(thread.projectPath)}`
    mango.ui.toast({
      title: `${title}: ${label}`, body, kind, timeout: kind === 'info' ? 6000 : 0,
      action: { label: 'Open', run: () => mango.chat.show(threadId) },
    })
    if (mango.settings.get('systemNotify') && !document.hasFocus()) mango.ui.notify(title, label)
  }

  mango.chat.onStatusChange((threadId, status) => {
    if (status === 'waiting' && mango.settings.get('notifyWaiting')) {
      tell(threadId, 'warning', 'Needs you', activityOf(mango.chat.get(threadId)))
    } else if (status === 'error' && mango.settings.get('notifyError')) {
      tell(threadId, 'error', 'Failed', activityOf(mango.chat.get(threadId)))
    }
  })
  mango.chat.onTurnEnd((threadId, ok) => {
    if (ok && mango.settings.get('notifyFinished')) tell(threadId, 'success', 'Finished', activityOf(mango.chat.get(threadId)))
  })

  mango.onBeforeClose(() => mango.storage.set('view', { ...view.value, query: '' }))
}
