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
  { key: 'done', title: 'Settled', hint: 'Chats you marked as settled' },
]

/** How many chats the "Last used" group holds. */
export const RECENT_COUNT = 5

export const STATUS_GROUPS = [
  ...STATUS_COLUMNS.filter(c => !['working', 'done'].includes(c.key)),
  { key: 'recent', title: 'Last used', hint: 'The five most recent idle chats' },
  ...STATUS_COLUMNS.filter(c => ['working', 'done'].includes(c.key)),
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

const notices = {
  waiting: { label: 'Needs you', timeout: 5000 },
  error: { label: 'Failed', timeout: 4000 },
  finished: { label: 'Finished', timeout: 2500 },
}

export function statusToast(thread, status, open, project = projectLabel(thread.projectPath)) {
  const { label, timeout } = notices[status]
  return {
    title: project + ' · ' + label,
    body: clip(thread.title, 48) || 'Untitled chat',
    kind: 'info',
    timeout,
    ...(status === 'finished' ? {} : { action: { label: 'Open', run: () => open(thread.id) } }),
  }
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

/** Keep a snapshot of exactly what the user sees, even if Mango inserts another tool row. */
export function pendingApprovals(thread) {
  const requests = []
  for (const message of thread?.messages ?? []) {
    message.parts?.forEach((part, partIndex) => {
      if (part.type === 'approval' && part.state === 'pending') {
        const { id, title, command, reason } = part
        requests.push({ messageId: message.id, partIndex, id, title, command, reason, part })
      }
    })
  }
  return requests
}

export function decideApproval(mango, threadId, request, allow) {
  const thread = mango.chat.get(threadId)
  const current = pendingApprovals(thread).find(r =>
    r.messageId === request.messageId && r.part === request.part && r.id === request.id &&
    r.title === request.title && r.command === request.command && r.reason === request.reason)
  if (!current) return false
  mango.stores.threads.resolveApproval(threadId, current.messageId, current.partIndex, allow)
  return true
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

export function approvalType(request) {
  const title = String(request.title || '')
  if (/network|internet|domain|host access/i.test(title)) return 'Network'
  if (/file|patch|edit|write/i.test(title)) return 'File'
  if (/shell|terminal|command|bash|powershell/i.test(title)) return 'Terminal'
  return 'Approval'
}

export function previewOf(thread) {
  const recent = []
  for (let i = thread.messages.length - 1; i >= 0 && recent.length < 6; i--) {
    const m = thread.messages[i]
    if (m.idle) continue
    const text = m.parts?.filter(p => p.type === 'text').map(p => p.text).join('\n')
    if (text) recent.unshift({ role: m.role, text: text.slice(0, 12000) })
  }
  return { recent, files: reportedChanges(thread) }
}

export function deepMatch(thread, query) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return thread.messages?.some(m => m.parts?.some(p =>
    (p.type === 'text' ? p.text : p.type === 'tool' ? p.target : '')?.toLowerCase().includes(q)))
}

const priorities = ['Low', 'Normal', 'High', 'Critical']
const priorityRank = label => priorities.indexOf(label || 'Normal')
const colors = ['#b297fc', '#5bc3ef', '#46c798', '#e7ac55', '#ea87a8', '#849df7']
// Pick a single topic from recent user requests. Never classify agent output,
// tool arguments or a project's directory (which often covers unrelated work).
const topics = [
  ['Shaders', /\b(?:shaders?|hlsl|glsl|shadergraph)\b/],
  ['VFX', /\b(?:vfx|particle systems?|partikeleffekte?)\b/],
  ['Physics', /\b(?:physics|physik|rigidbody(?:2d)?|colliders?(?:2d)?|kollision\w*|collisions?)\b/],
  ['Multiplayer', /\b(?:multiplayer|netcode|mehrspieler|matchmaking)\b/],
  ['Save System', /\b(?:save ?(?:game|system)s?|spielst[aä]nd\w*|speichersystem)\b/],
  ['Level Design', /\b(?:level[ -]?(?:design|editor|layout)|map design)\b/],
  ['Game AI', /\b(?:game ai|gegner[ -]?ki|enemy ai|navmesh|pathfinding)\b/],
  ['UI/HUD', /\b(?:hud|health ?bar|lebensleiste|in[ -]?game ui)\b/],
  ['Gameplay', /\b(?:gameplay|spielmechanik\w*|player ?controller|player movement|spielerbewegung|charaktersteuerung|jump mechanic|bewegungssteuerung)\b/],
  ['Game Design', /\b(?:game[ -]?design|spieldesign)\b/],
  ['Playtest', /\bplay[ -]?tests?\b/],
  ['Balancing', /\b(?:balancing|game balance)\b/],
  ['Quests', /\bquest(?:s|line|log|system)?\b/],
  ['Combat', /\b(?:combat|kampfsystem|melee)\b/],
  ['2D Art', /\b(?:2d art|pixel[ -]?art|sprites?|spritesheets?)\b/],
  ['3D Art', /\b(?:3d (?:art|model\w*)|blender|meshes)\b/],
  ['Animation', /\b(?:animations?|animationen|animator|keyframes?)\b/],
  ['Audio', /\b(?:audio|sfx|sound(?:s|effekte?)?|musik|music)\b/],
  ['Optimization', /\b(?:performance|optimi[sz]ation|optimierung|framerate|fps)\b/],
  ['Unity', /\b(?:unity(?:3d)?|monobehaviour|gameobjects?|prefabs?|scriptableobjects?|unityeditor|unityengine|unitypackage)\b/],
  ['Game Dev', /\b(?:game[ -]?dev(?:elopment)?|spiele?entwicklung)\b/],
  ['Frontend', /\b(?:frontend|css|html|vue|react|ui|layout|dashboard|buttons?|dropdown|oberfl[aä]che|menüs?|tooltips?|sidebar|seitenleiste|kopfzeile|fullscreen|vollbild|kartenlayout|card layout)\b/],
  ['Backend', /\b(?:backend|datenbank|database|sql|rest api|api[ -]?endpoint|postgres\w*)\b/],
  ['Bugfix', /\b(?:bugs?|bugfix|fehler|crashes|crash|absturz|exception)\b/],
  ['Testing', /\b(?:tests?|testen|unit[ -]?tests?|pytest|playwright)\b/],
  ['Plugins', /\b(?:plugins?|plug-ins?|mission control|flight recorder)\b/],
  ['Git', /\b(?:github|gitlab|git|pull requests?|merge requests?|rebase)\b/],
  ['Build', /\b(?:builds?|kompilieren|kompilierung|compiler|deployment|deployen)\b/],
  ['Refactoring', /\b(?:refactor(?:ing|en)?|umstrukturieren)\b/],
  ['Docs', /\b(?:readme|documentation|doku(?:mentation)?)\b/],
]
const tagPresets = topics.map(([tag]) => tag).sort()
export function detectTopic(thread) {
  const match = text => {
    const sample = (text.length > 3000 ? text.slice(0, 1500) + '\n' + text.slice(-1500) : text).toLowerCase()
    return topics.find(([,pattern]) => pattern.test(sample))?.[0]
  }
  const messages = thread.messages ?? []
  let index = messages.length
  const scan = count => {
    while (index && count) {
      const m = messages[--index]
      if (m.role !== 'user' || m.fromAgent) continue
      let hasText = false
      for (const part of m.parts ?? []) {
        if (part.type !== 'text' || !part.text?.trim()) continue
        hasText = true
        const tag = match(part.text)
        if (tag) return tag
      }
      if (hasText) count--
    }
  }
  // Existing runs may have many short follow-ups. Only look further back
  // when neither the recent requests nor the title identifies the topic.
  const recent = 3
  const activeLimit = 30
  return scan(recent) ?? match(thread.title || '') ?? (inPlay(thread) ? scan(activeLimit - recent) : undefined)
}

export function chatTags(manual, topic) {
  const tags = manual ?? []
  return topic && !tags.some(t => t.toLowerCase() === topic.toLowerCase()) ? [...tags, topic] : tags
}
const parseTags = text => [...new Set(text.split(',').map(x => x.trim()).filter(Boolean))]
export function toggleTag(text, tag) {
  const tags = parseTags(text)
  const matches = t => t.toLowerCase() === tag.toLowerCase()
  return (tags.some(matches) ? tags.filter(t => !matches(t)) : [...tags, tag]).join(', ')
}
const inPlay = t => ['running','queued','waiting'].includes(t.status)
function waitAge(t) { return t.waitSince || t.updatedAt || Infinity }

// Public standard short-context API rates, USD per million (2026-12-18).
// https://developers.openai.com/api/docs/pricing and individual model pages.
// Mango does not split cached input or identify the historical model per turn.
export const standardRates = {
  'gpt-6.3-astra': { input: 8, output: 40 },
  'gpt-6.2-astra': { input: 8, output: 40 },
  'gpt-6.2-sol': { input: 2, output: 10 },
  'gpt-6.1-terra': { input: 1, output: 5 },
  'gpt-6-luna': { input: 0.1, output: 0.5 },
  'gpt-5.5': { input: 5, output: 30 },
  'gpt-5.4': { input: 2.5, output: 15 },
  'gpt-5.4-mini': { input: 0.75, output: 4.5 },
}
const periods = { all: 'All time', today: 'Today', yesterday: 'Yesterday', week: '7 days', month: '30 days' }
const statsKeys = ['tokens', 'unpriced', 'input', 'output', 'turns', 'ok', 'timed', 'ms', 'files', 'estimated', 'pricedByRate']
function blankStats() {
  return { tokens: 0, unpriced: 0, input: 0, output: 0, turns: 0, ok: 0, timed: 0, ms: 0, files: 0,
    estimated: 0, pricedByRate: 0, costUsd: null }
}
function mergeStats(target, source) {
  for (const key of statsKeys) target[key] += source[key] || 0
  if (Number.isFinite(source.costUsd)) target.costUsd = (target.costUsd ?? 0) + source.costUsd
  return target
}
function countUsage(row, usage) {
  if (!usage) return
  const input = Number(usage.input) || 0, output = Number(usage.output) || 0
  row.tokens += input + output
  if (Number.isFinite(usage.costUsd)) row.costUsd = (row.costUsd ?? 0) + usage.costUsd
  else {
    row.input += input
    row.output += output
    row.unpriced += input + output
  }
}

// Bucket by local calendar day, including daylight saving transitions. No message
// text or file paths are needed to combine usage from different windows.
export function historyStats(thread, now = Date.now()) {
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  const day = offset => new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset).getTime()
  const bounds = { today: day(0), yesterday: day(1), week: day(6), month: day(29) }
  const result = { all: blankStats() }
  for (const m of thread.messages ?? []) {
    if (!m.usage && !m.outcome) continue
    const row = blankStats()
    countUsage(row, m.usage)
    if (!m.idle && m.role === 'agent' && ['done', 'error', 'stopped'].includes(m.outcome)) {
      row.turns++
      if (m.outcome === 'done') row.ok++
      if (Number.isFinite(m.elapsedMs)) { row.timed++; row.ms += m.elapsedMs }
      row.files = new Set((m.parts ?? []).filter(isWrite).map(p => p.target).filter(Boolean)).size
    }
    mergeStats(result.all, row)
    for (const key of Object.keys(bounds)) {
      if (m.createdAt >= bounds[key] && (key !== 'yesterday' || m.createdAt < bounds.today)) {
        mergeStats(result[key] ??= blankStats(), row)
      }
    }
  }
  return result
}
function withLive(past, live) {
  if (!live) return past
  const snapshot = { ...past }
  for (const key of ['today','week','month','all']) {
    const row = { ...(past[key] ?? blankStats()) }
    countUsage(row, live)
    snapshot[key] = row
  }
  return snapshot
}
export function boardStats(chats, statsOf, period, rates = {}) {
  const total = blankStats()
  const groups = { projects: new Map(), models: new Map(), agents: new Map(), chats: new Map() }
  const add = (map, key, row) => {
    if (!map.has(key)) map.set(key, blankStats())
    mergeStats(map.get(key), row)
  }
  for (const t of chats) {
    if (t.archived) continue
    const item = statsOf(t)?.[period]
    if (!item || (!item.turns && !item.tokens && item.costUsd == null)) continue
    const row = { ...item }
    const rate = t.agent === 'codex' && rates[t.model]
    if (rate && row.unpriced && Number.isFinite(rate.input) && Number.isFinite(rate.output)) {
      row.estimated = (row.input * rate.input + row.output * rate.output) / 1e6
      row.pricedByRate = row.unpriced
    }
    mergeStats(total, row)
    const agent = agentLabel(t.agent)
    add(groups.projects, t.projectPath, row)
    add(groups.models, agent + ' · ' + (t.model || 'Unknown'), row)
    add(groups.agents, agent, row)
    add(groups.chats, t.id, row)
  }
  return { ...total, ...groups }
}
function costText(usd) {
  if (usd == null) return '—'
  return '$' + usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 5 })
}

function estimateText(usd, format = formatCost) {
  return '≈ ' + format(usd)
}

function measuredUsage(thread, live) {
  const row = blankStats()
  for (const message of thread?.messages ?? []) countUsage(row, message?.usage)
  countUsage(row, live)
  const { tokens, costUsd, unpriced } = row
  return { tokens, costUsd, unpriced }
}

/** What a chat has used so far: tokens, and the cost when the agent's CLI reported one (null otherwise). */
export function usageOf(thread, live) {
  const { tokens, costUsd } = measuredUsage(thread, live)
  return { tokens, costUsd }
}

/** Mango records usage per reply, but only the chat's current model is available. */
export function usageBreakdown(threads, hiddenProjects, live, measure = measuredUsage) {
  const projects = new Map(), models = new Map()
  const accumulate = (map, key, usage) => {
    const prev = map.get(key)
    map.set(key, prev ? { ...addUsage(prev, usage), unpriced: prev.unpriced + usage.unpriced } : usage)
  }
  let total = { tokens: 0, costUsd: null }
  for (const t of threads) {
    if (t.archived || hiddenProjects.includes(t.projectPath)) continue
    const usage = measure(t, live.get(t.id))
    if (!usage.tokens && usage.costUsd === null) continue
    total = addUsage(total, usage)
    accumulate(projects, t.projectPath, usage)
    accumulate(models, agentLabel(t.agent) + ' · ' + (t.model || 'Unknown'), usage)
  }
  return { ...total, projects, models }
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
export function matchesQuery(thread, query, note) {
  const q = String(query ?? '').trim().toLowerCase()
  if (!q) return true
  const hay = [thread.title, note, projectName(thread.projectPath), placeName(thread.projectPath), agentLabel(thread.agent), thread.agent, thread.model, thread.branch]
  return hay.some(v => v && String(v).toLowerCase().includes(q))
}

function hasApproval(thread) {
  return ['waiting', 'running'].includes(thread.status) &&
    thread.messages?.some(message => message.parts?.some(part => part.type === 'approval' && part.state === 'pending'))
}

// A successful turn returns to Working. Keep unread results separate from manually settled chats.
export function boardStatus(thread) {
  if (thread.status === 'running' && hasApproval(thread)) return 'waiting'
  if (thread.archived || thread.seen || !['working', 'done'].includes(thread.status)) return thread.status
  const last = thread.messages?.findLast(m => !m.idle)
  if (last?.role === 'agent' && (last.outcome === 'done' || (!last.outcome && thread.seen === false))) return 'finished'
  return thread.status
}

function byUrgency(a, b) {
  const d = (URGENCY[a.thread.status] ?? 9) - (URGENCY[b.thread.status] ?? 9)
  return d !== 0 ? d : (b.thread.updatedAt ?? 0) - (a.thread.updatedAt ?? 0)
}

// Reconstruct starts for chats already active when the plugin loads.
function runStart(thread) {
  if (thread.remoteWindow) return thread.start
  return thread.messages?.findLast(m => m.role === 'agent' && !m.idle)?.createdAt
    ?? thread.messages?.findLast(m => m.role === 'user')?.createdAt ?? thread.createdAt ?? 0
}

/** Running cards keep their place through tool updates, steering and pin changes. */
function comparator(sort, pinned, starts) {
  const pins = new Set(pinned)
  const base =
    sort === 'recent' ? (a, b) => (b.thread.updatedAt ?? 0) - (a.thread.updatedAt ?? 0)
    : sort === 'title' ? (a, b) => String(a.thread.title ?? '').localeCompare(String(b.thread.title ?? ''))
    : byUrgency
  return (a, b) =>
    Number(b.status === 'finished') - Number(a.status === 'finished') ||
    Number(b.status === 'running') - Number(a.status === 'running') ||
    (a.status === 'running'
      ? (starts.get(a.thread.id) ?? runStart(a.thread)) - (starts.get(b.thread.id) ?? runStart(b.thread)) ||
        a.thread.id.localeCompare(b.thread.id)
      : (Number(pins.has(b.thread.id)) - Number(pins.has(a.thread.id))) || base(a, b))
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
  notes = {},
  organizer = {}, deep = false, waitTime = waitAge, remoteMatches = new Set(),
  showArchived = false,
  showSubagents = false,
  openProjects = [],
  starts = new Map(),
  pinned = [],
  sort = 'urgency',
  hiddenGroups = [],
}) {
  const hidden = new Set(hiddenProjects)
  const visible = (threads ?? []).filter(
    t => (showArchived || !t.archived) && !hidden.has(t.projectPath) && (matchesQuery(t, query, [notes[t.id], ...(organizer[t.id]?.tags ?? [])].join(' ')) || (deep && (remoteMatches.has(t.id) || deepMatch(t, query)))),
  )
  const ids = new Set(visible.map(t => t.id))

  const children = new Map()
  const cards = []
  for (const thread of visible) {
    const isChild = Boolean(thread.parentId) && ids.has(thread.parentId)
    if (isChild && !showSubagents && !hasApproval(thread)) {
      if (!children.has(thread.parentId)) children.set(thread.parentId, [])
      children.get(thread.parentId).push(thread)
    } else {
      cards.push({ thread, status: boardStatus(thread), children: [] })
    }
  }
  for (const card of cards) card.children = children.get(card.thread.id) ?? []
  const compare = comparator(sort, pinned, starts)
  const ordered = (a,b) => {
    if (a.status === b.status && a.status !== 'running') {
      if (a.status === 'waiting') {
        const age = waitTime(a.thread) - waitTime(b.thread)
        if (age) return age
      }
      const rank = priorityRank(organizer[b.thread.id]?.priority) - priorityRank(organizer[a.thread.id]?.priority)
      if (rank) return rank
    }
    return compare(a,b)
  }
  cards.sort(ordered)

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
    const recent = hiddenGroups.includes('status:recent') ? [] : cards
      .filter(c => c.status === 'working')
      .sort((a, b) => (b.thread.updatedAt ?? 0) - (a.thread.updatedAt ?? 0))
      .slice(0, RECENT_COUNT)
      .sort(ordered)
    const inRecent = new Set(recent)
    columns = STATUS_GROUPS.map(col => ({
      key: `status:${col.key}`,
      title: col.title,
      hint: col.hint,
      status: col.key,
      cards: col.key === 'recent' ? recent : cards.filter(c => c.status === col.key && !inRecent.has(c)),
    })).filter(col => col.cards.length > 0 || hiddenGroups.includes('status:' + col.status))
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
    const status = t.status === 'running' && hasApproval(t) ? 'waiting' : t.status
    if (status in out) out[status]++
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
.mc .mc-board[data-size="Small"] { --mc-size: 235px; }
.mc .mc-board[data-size="Large"] { --mc-size: 365px; }
.mc-card.mc-selected { outline: 2px solid var(--accent-line); background: var(--bg-active); }
.mc-more { background: transparent; padding: 0 3px; cursor: pointer; border: 0; color: var(--fg-muted); font-weight: bold; }
.mc-more:hover { color: var(--fg); background: var(--bg-active); }
.mc .mc-palette { display: grid; gap: 5px; padding: 12px; max-height: 45%; overflow: auto; background: var(--bg-inset); }
.mc-palette-top { display: flex; align-items: center; gap: 8px; }
.mc-palette-top .mc-search { min-width: 0; flex: 1; background: var(--bg-panel); }
.mc-palette small { color: var(--fg-muted); line-height: 1.6; }
.mc-palette [role=listbox] { display: grid; min-height: 0; gap: 3px; overflow-y: auto; }
.mc-palette .mc-action { overflow-wrap: anywhere; text-align: left; }
.mc-palette [aria-selected=true] { box-shadow: inset 3px 0 var(--accent-line); background: var(--bg-active); }
.mc .mc-options .mc-seg { flex-wrap: wrap; }
.mc-options section { display:grid; grid-template-columns: repeat(auto-fit,minmax(min(245px,100%),1fr)); gap: 4px 16px; align-items:center; }
.mc-options small { color:var(--fg-muted); }
.mc .mc-projectbar { flex-wrap: nowrap; overflow-x:auto; flex:none; }
.mc-projectbar button { flex:none; }
.mc-options { display:grid; grid-template-columns:minmax(0,1fr); gap:12px; padding:12px var(--space-6); max-height:45%; overflow:auto; flex:none; }
.mc-options section { background:var(--bg-panel); border-radius:var(--radius-lg); padding:12px; min-width:0; }
.mc-options h3 { margin:2px 6px 8px; font-size:var(--text-sm); }
.mc-options label { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:7px 6px; border-radius:var(--radius-sm); font-size:var(--text-sm); color:var(--fg-muted); cursor:pointer; }
.mc-options label:hover { background:var(--bg-hover); }
.mc-options label:has(:disabled) { opacity:.5; cursor:default; }
.mc-options input { margin:0; accent-color:var(--ripe-running); cursor:inherit; }
.mc-top { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); padding: var(--space-5) var(--space-6) var(--space-3); }
.mc-title { font-size: var(--text-xl); font-weight: 600; letter-spacing: -0.01em; }
.mc-sum { font-size: var(--text-sm); color: var(--fg-subtle); font-variant-numeric: tabular-nums; }
button.mc-sum { border: 0; background: transparent; padding: 0; cursor: pointer; font-family: inherit; }
button.mc-sum:hover, button.mc-sum[aria-expanded="true"] { color: var(--fg); }
.mc-sum[aria-expanded]::after { content: ' ▾'; }
.mc-sum[aria-expanded="true"]::after { content: ' ▴'; }
.mc-breakdown { flex: none; max-height: 32%; overflow: auto; margin: 0 var(--space-3) var(--space-3); padding: var(--space-3); border-radius: var(--radius-lg); background: var(--bg-panel); font-size: var(--text-sm); }
.mc-breakdown table { width: 100%; font: inherit; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.mc-breakdown :is(th,td) { text-align: right; padding: 5px; border-bottom: 1px solid var(--line-soft); }
.mc-breakdown :is(th,td):first-child { text-align: left; overflow-wrap: anywhere; }
.mc-breakdown th, .mc-breakdown small { color: var(--fg-muted); font-weight: normal; }
.mc-breakdown small { display: block; margin-top: 6px; }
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
.mc-board { --mc-size: 275px; flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; gap: var(--space-5); padding: var(--space-5) var(--space-6); overflow: auto; }
.mc-group { flex: none; }
.mc-folded .mc-group-head { margin-bottom: 0; }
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
.mc-hide, .mc-stop, .mc-settle, .mc-pin { display: inline-flex; flex: none; transition: opacity var(--dur-fast); }
@media (hover: hover) {
  .mc-hide, .mc-stop, .mc-settle, .mc-pin:not(.is-pinned) { opacity: 0; pointer-events: none; }
  .mc-group-head:is(:hover, :focus-within) .mc-hide,
  .mc-card:is(:hover, :focus-within) :is(.mc-stop, .mc-settle, .mc-pin) { opacity: 1; pointer-events: auto; }
}
.mc button { white-space: nowrap; }
.mc-group, .mc-card, .mc-chip { min-width: 0; }
.mc-chip { max-width: 100%; }
.mc-chip span.mc-heading { min-width: 0; }
.mc-group-head { min-height: 22px; }
.mc-group-head .mc-count { font-variant-numeric: tabular-nums; background: var(--bg-inset); border-radius: var(--radius-pill); padding: 1px 7px; }
.mc-highlights .mc-card[data-status="running"] { box-shadow: inset 3px 0 var(--ripe-running); }
.mc-card:active { background: var(--bg-active); }
.mc-compact .mc-card { padding: var(--space-2) var(--space-3); }
.mc-compact .mc-doing { -webkit-line-clamp: 1; }
.mc-compact .mc-board { --mc-size: 240px; gap: var(--space-4) var(--space-3); }
.mc-compact .mc-cards { gap: var(--space-2); }
.mc-highlights .mc-card[data-status="finished"] { box-shadow: inset 3px 0 var(--ripe-done); }
.mc-finished { color: var(--ripe-done-fg); font-weight: 700; }
.mc-details, .mc-project { display: flex; align-items: center; gap: 6px; min-width: 0; }
.mc-details { gap: var(--space-3); margin-block: 2px; }
.mc-project { max-width: 65%; font-size: var(--text-sm); font-weight: 600; }
.mc-details .mc-meta { flex: 1; min-width: 0; }
.mc-toolbar .mc-chip { background: var(--bg-inset); padding: 5px 10px; font-size: var(--text-sm); opacity: 1; }
.mc-chevron { display:inline-block; flex:none; width:6px; height:6px; box-sizing:border-box; border:solid currentColor; border-width:0 1.5px 1.5px 0; transform:translateY(-1px) rotate(45deg); }
.mc-toolbar .mc-chip:hover { background: var(--bg-hover); }
.mc-toolbar .mc-chip[aria-pressed="true"] { background: var(--bg-active); color: var(--fg); }
.mc-restore { color: var(--fg-subtle); font-size: var(--text-xs); }
.mc-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(var(--mc-size), 100%), 1fr)); gap: var(--space-3); }
.mc-empty { font-size: var(--text-sm); color: var(--fg-faint); }
.mc-card { position: relative; display: flex; flex-direction: column; gap: var(--space-1); background: var(--bg-panel); border-radius: var(--radius-lg); padding: var(--space-4); cursor: pointer; color: inherit; font: inherit; transition: background var(--dur-fast); }
.mc-card:hover { background: var(--bg-raised); }
.mc-card:focus-visible { outline: 2px solid var(--accent-line); outline-offset: 1px; }
.mc-highlights .mc-card[data-status="waiting"] { box-shadow: inset 3px 0 0 var(--ripe-waiting); }
.mc-highlights .mc-card[data-status="error"] { box-shadow: inset 3px 0 0 var(--ripe-error); }
.mc-card-top { display: flex; align-items: center; gap: var(--space-2); }
.mc-card-title { flex: 1; min-width: 0; font-size: var(--text-md); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mc-time { font-size: var(--text-xs); color: var(--fg-faint); }
.mc-meta { font-size: var(--text-xs); color: var(--fg-subtle); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mc-doing { margin-top: var(--space-1); font-size: var(--text-sm); color: var(--fg-muted); line-height: var(--leading-tight); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.mc:not(.mc-compact) .mc-card[data-status="finished"] .mc-doing { -webkit-line-clamp: 3; }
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
.mc-card .mc-options { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-top: var(--space-2); }
.mc-reply { flex: 1; min-width: 120px; background: var(--bg-inset); color: var(--fg); border: 1px solid transparent; border-radius: var(--radius-sm); padding: 4px 10px; font: inherit; font-size: var(--text-sm); }
.mc-reply:focus { outline: none; border-color: var(--accent-line); }
.mc-approval { cursor: auto; user-select: text; overflow-wrap: anywhere; white-space: pre-wrap; font-size: var(--text-sm); padding: var(--space-3); background: var(--bg-inset); border-radius: var(--radius-sm); }
.mc-approval strong, .mc-approval summary, .mc-approval-reason { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.mc-approval summary { cursor: pointer; font: var(--text-xs) monospace; margin: var(--space-2) 0; }
.mc-approval summary::marker { color: var(--ripe-waiting-fg); }
.mc-approval strong { display: block; color: var(--ripe-waiting-fg); }
.mc-approval pre { white-space: pre-wrap; max-height: 220px; overflow: auto; margin: var(--space-2) 0; font-size: var(--text-xs); }
.mc-actions { display: flex; gap: var(--space-2); margin-top: var(--space-2); }
.mc-none { display: flex; flex-direction: column; align-items: center; justify-content: center; flex: 1; gap: var(--space-3); color: var(--fg-subtle); font-size: var(--text-md); }
.mc { container-type: inline-size; min-width: 0; }
.mc-layout { display: flex; flex: 1; min-height: 0; border-top: 1px solid var(--line-soft); }

.mc-toolbar { padding-bottom: var(--space-4); }
.mc-meter, .mc-action, .mc-fold { border: 0; font: inherit; color: var(--fg-muted); background: transparent; cursor: pointer; border-radius: var(--radius-sm); }
.mc-meter, .mc-action { font-size: var(--text-sm); display: inline-flex; align-items: center; gap: 8px; padding: 5px 9px; background: var(--bg-panel); }
.mc-meter b { font-weight: 650; color: var(--mc-tone, var(--fg)); font-variant-numeric: tabular-nums; }
.mc-meter[data-status="finished"] { --mc-tone: var(--ripe-done-fg); }
.mc-meter[data-status="running"] { --mc-tone: var(--ripe-running); }
.mc-meter[data-status="waiting"] { --mc-tone: var(--ripe-waiting-fg); }
.mc-meter[data-status="queued"] { --mc-tone: var(--ripe-queued); }
.mc-meter[data-status="error"] { --mc-tone: var(--ripe-error-fg); }
.mc-removed { color: var(--ripe-error-fg); }
.mc-meter:hover, .mc-action:hover, .mc-fold:hover { color: var(--fg); background: var(--bg-hover); }
.mc-meter[aria-pressed="true"] { color: var(--fg); background: var(--bg-active); box-shadow: inset 0 -2px var(--mc-tone, var(--accent-line)); }
.mc-fold { width: 22px; height: 22px; font-size: 15px; flex: none; }
.mc-group-head { color: var(--fg); font-weight: 600; margin-bottom: var(--space-2); }
.mc-card { min-height: 124px; }
.mc-card:hover { outline: 1px solid var(--line-soft); }
.mc-project { background: oklch(0.65 0.12 var(--mc-hue) / 0.12); padding-right: 7px; border-radius: var(--radius-xs); }
.mc-review { width: min(760px, 90vw); max-height: 85vh; margin: auto; padding: 0; color: var(--fg); background: var(--bg-panel); border: 1px solid var(--line-soft); border-radius: var(--radius-lg); }
.mc-review::backdrop { background: rgb(0 0 0 / 42%); }
.mc-review-inner { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; padding: 16px; }
.mc-review select { color: inherit; background: var(--bg-inset); min-width: 0; padding: 6px; border: 1px solid var(--line-soft); }
.mc-review-lines { user-select: text; overflow: auto; max-height: 55vh; padding: 10px; background: var(--bg-inset); }
.mc-review-lines pre { margin: 0; white-space: pre; font-size: var(--text-sm); line-height: 1.55; }
.mc-review-lines [data-kind="add"] { color: var(--ripe-done-fg); }
.mc-review-lines [data-kind="del"] { color: var(--ripe-error-fg); }
button.mc-diff { background: transparent; padding: 2px 0; cursor: pointer; border: 0; align-self: flex-start; }
button.mc-diff:hover { color: var(--fg); text-decoration: underline; }
.mc-diff, .mc-foot { display: flex; align-items: center; gap: 6px; color: var(--fg-subtle); font-size: var(--text-xs); }
.mc-foot { margin-top: auto; padding-top: 5px; flex-wrap: wrap; }
.mc-foot .mc-meta { flex: 1; min-width: 0; }
.mc-foot .mc-action { padding: 4px 6px; background: var(--bg-inset); font-size: var(--text-xs); }
.mc-foot .mc-action:hover { background: var(--bg-active); }
.mc-time { font-variant-numeric: tabular-nums; white-space: nowrap; }
.mc-note { min-width: 0; border: 0; background: var(--bg-inset); color: var(--fg-muted); border-radius: var(--radius-sm); text-align: left; padding: 4px 7px; cursor: pointer; font-size: var(--text-sm); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.mc-note:hover { background: var(--bg-hover); color: var(--fg); }
.mc-quiet { color: var(--ripe-waiting-fg); }
.mc-compact .mc-card { min-height: 0; }
.mc-dashboard .mc-top > :is(.mc-text-btn:not(.mc-sum), .mc-seg, .mc-search, :last-child) { display: none; }
.mc-dashboard .mc-meter { flex: 1; justify-content: space-between; font-size: var(--text-md); }
.mc-dashboard .mc-meter b { font-size: var(--text-xl); }
.mc-dashboard .mc-card-title { font-size: var(--text-lg); }
.mc.mc-oled { --bg-canvas: #000; --bg-panel:#101010; --bg-inset:#060606; --bg-raised:#181818; --bg-active:#202020; --fg:#eee; --fg-muted:#ccc; --fg-subtle:#aaa; --fg-faint:#aaa; }
.mc .mc-card { border-radius: var(--mc-radius); }
.mc:not(.mc-compact) .mc-cards { gap: var(--mc-spacing); }
.mc-line { display:flex; flex-wrap:wrap; align-items:center; gap:6px; min-width:0; font-size:var(--text-sm); overflow-wrap:anywhere; }
.mc-line:empty { display:none; }
.mc-line .mc-seg { flex-wrap:wrap; }
.mc-pane { width:min(660px,92vw); }
.mc-pane .mc-review-inner > .mc-line:first-child { position:sticky; top:0; background:var(--bg-panel); padding:8px 0; z-index:1; }
.mc-pane .mc-action, .mc-breakdown .mc-action { background:var(--bg-inset); }
.mc-pane .mc-action:hover,.mc-breakdown .mc-action:hover { background:var(--bg-active); }
.mc-field { display:grid; gap:6px; min-width:0; font-size:var(--text-sm); color:var(--fg-muted); }
.mc-field :is(input,textarea,select), .mc-filter { min-width:0; max-width:100%; color:var(--fg); background:var(--bg-inset); border:1px solid var(--line-soft); border-radius:var(--radius-sm); padding:7px; font:inherit; }
.mc-filter { max-width:165px; cursor:pointer; padding:4px; font-size:var(--text-sm); }
.mc-message { padding:12px; background:var(--bg-inset); font-size:var(--text-sm); line-height:1.55; border-radius:var(--radius-sm); white-space:pre-wrap; overflow-wrap:anywhere; user-select:text; }
.mc-message b { display:block; margin-bottom:4px; color:var(--fg-muted); }
.mc-message pre { overflow:auto; max-height:260px; }
.mc-message summary { cursor:pointer; }
.mc-pane textarea { resize:vertical; min-height:70px; max-height:35vh; }
.mc-priority,.mc-tag { font-size:var(--text-xs); }
.mc-priority[data-rank="Critical"] { color:var(--ripe-error-fg); }
.mc-priority[data-rank="High"] { color:var(--ripe-waiting-fg); }
.mc-tag { border:0; padding:2px 6px; border-radius:var(--radius-sm); background:color-mix(in srgb,currentColor 11%, transparent); cursor:pointer; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.mc-tags { display:flex; gap:5px; align-items:center; min-width:0; }
.mc-tags .mc-tag { min-width:0; max-width:76%; }
.mc-tags .mc-more-tags { color:var(--fg-subtle); flex:none; background:var(--bg-inset); }
.mc-tag:hover { box-shadow:inset 0 0 0 1px currentColor; }
.mc-organize { width:min(390px,92vw); }
.mc-organize .mc-review-inner > .mc-line:first-child { padding:0; }
.mc-organize .mc-meta { margin-top:-9px; }
.mc-organize .mc-tag { padding:4px 8px; max-width:100%; }
.mc-organize-fields { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(140px,100%),1fr)); gap:12px; }
.mc-organize .mc-review-inner > .mc-action { justify-content:center; background:var(--bg-active); color:var(--fg); padding:8px; }
.mc-auto { display:flex; align-items:center; gap:5px; color:var(--fg-muted); font-size:var(--text-xs); cursor:pointer; }
.mc-auto input { margin:0; accent-color:var(--accent); }
.mc-tag-picker { position:relative; display:grid; min-width:0; gap:4px; }
.mc-tag-input { min-width:0; display:flex; gap:6px; }
.mc-tag-input input { flex:1; min-width:0; padding:8px 10px; font:inherit; font-size:var(--text-sm); background:var(--bg-inset); color:var(--fg); border:1px solid var(--line-soft); border-radius:var(--radius-sm); }
.mc-tag-list { position:absolute; top:calc(100% + 3px); left:0; right:0; z-index:2; border:1px solid var(--line-soft); box-shadow:0 6px 16px #0003; min-width:0; max-height:112px; overflow:auto; background:var(--bg-inset); border-radius:var(--radius-sm); padding:4px; }
.mc-tag-list button { display:block; width:100%; text-align:left; overflow:hidden; text-overflow:ellipsis; border:0; border-radius:var(--radius-sm); background:transparent; color:var(--fg-muted); padding:6px; cursor:pointer; font:inherit; font-size:var(--text-sm); }
.mc-tag-list button::before { content:''; display:inline-block; width:7px; height:7px; background:var(--tag-color); margin-right:8px; border-radius:50%; }
.mc-tag-list button:is(:hover,:focus-visible) { background:var(--bg-active); color:var(--fg); }
.mc-away { font-size:var(--text-sm); color:var(--fg-muted); }
.mc-breakdown tbody tr:last-child { background:var(--bg-inset); font-weight:600; }
.mc-breakdown td { white-space:nowrap; }
.mc-breakdown table { min-width:740px; }
.mc-breakdown .mc-line { position:sticky; left:0; }
.mc-time { min-width:0; overflow:hidden; text-overflow:ellipsis; }
.mc-group-head .mc-action { flex:none; }
.mc-group-head { flex-wrap:wrap; }
.mc .mc-toolbar { flex:none; }
@container (max-width: 870px) {
  .mc-top, .mc-board, .mc-chips { padding-inline: var(--space-3); }
  .mc-top { gap: var(--space-2); }
  .mc-toolbar { flex-wrap: nowrap; overflow-x: auto; }
  .mc-toolbar > * { flex: none; }
  .mc-top .mc-sum { font-size: var(--text-xs); }
}
@media (prefers-reduced-motion: no-preference) {
  .mc-highlights .mc-group[data-status="running"] .mc-pip { animation: mc-pulse 2s ease-in-out infinite; }
  .mc-highlights .mc-card[data-status="finished"] { animation: mc-result 1.2s ease-out; }
  @keyframes mc-pulse { 50% { opacity: .45; } }
  @keyframes mc-result { from { background: color-mix(in srgb, var(--ripe-done) 18%, var(--bg-panel)); } }
}
`

/* ------------------------------------------------------------------ plugin */

export function filterCards(columns, pinned, focus) {
  const pins = new Set(pinned)
  const cards = columns.flatMap(col => col.cards)
  const filters = [
    ['all', 'All', () => true],
    ...STATUS_GROUPS.filter(c => !['recent', 'working', 'done'].includes(c.key))
      .map(c => [c.key, c.title, card => card.status === c.key]),
    ['pinned', 'Pinned', card => pins.has(card.thread.id)],
    ['focus', 'Focus', card => !['working', 'done'].includes(card.status)],
  ]
  const counts = filters.map(([key, label, match]) => [key, label, cards.filter(match).length])
  const match = filters.find(([key]) => key === focus)[2]
  const shown = focus === 'all' ? columns : columns
    .map(col => ({ ...col, cards: col.cards.filter(match) }))
    .filter(col => col.cards.length)
  return { counts, shown }
}

export function planProgress(thread) {
  const part = thread.messages?.findLast(m => !m.idle)?.parts?.findLast(p =>
    p.type === 'tool' && p.label === 'Updated plan' && p.status === 'ok')
  return /^\d+\/[1-9]\d*$/.test(part?.summary) ? part.summary : ''
}

export function reorder(ids, source, target) {
  if (source === target || !ids.includes(source) || !ids.includes(target)) return ids
  const next = ids.filter(id => id !== source)
  next.splice(ids.indexOf(target), 0, source)
  return next
}

export function duration(ms) {
  const secs = Math.max(0, Math.floor(ms / 1000))
  const pad = n => String(n).padStart(2, '0')
  return (secs >= 3600 ? Math.floor(secs / 3600) + ':' : '') + pad(Math.floor(secs / 60) % 60) + ':' + pad(secs % 60)
}

function isWrite(part) {
  return part.type === 'tool' && part.status === 'ok' && ['write', 'edit'].includes(part.tool)
}

/** Compare reported targets only. A shared file is a hint, not proof of a conflict. */
export function sharedEdits(threads) {
  const paths = new Map(), byThread = new Map()
  for (const t of threads) {
    if (t.archived || !['running', 'waiting'].includes(t.status)) continue
    const root = String(t.worktree || t.projectPath || '').replaceAll('\\', '/').replace(/\/$/, '')
    if (!root) continue
    for (const part of t.messages?.findLast(m => !m.idle)?.parts ?? []) {
      if (part.type !== 'tool' || !['write', 'edit'].includes(part.tool) ||
          !['ok', 'running'].includes(part.status) || !part.target) continue
      const path = part.target.replaceAll('\\', '/').replace(/^\.\//, '')
      const absolute = /^(?:\/|[a-z]:\/)/i.test(path) ? path : root + '/' + path
      const key = /^[a-z]:\//i.test(absolute) ? absolute.toLowerCase() : absolute
      if (!paths.has(key)) paths.set(key, new Map())
      paths.get(key).set(t.id, { path, title: t.title || 'Untitled chat' })
    }
  }
  for (const owners of paths.values()) {
    if (owners.size < 2) continue
    for (const [id, file] of owners) {
      if (!byThread.has(id)) byThread.set(id, [])
      const others = [...owners].filter(([other]) => other !== id).map(([, item]) => item.title)
      byThread.get(id).push(file.path + ' · ' + others.join(', '))
    }
  }
  return byThread
}

export function reportedChanges(thread) {
  const files = new Map()
  const last = thread.messages?.findLast(m => !m.idle)
  for (const part of last?.parts ?? []) {
    if (!isWrite(part) || !part.target) continue
    if (!files.has(part.target)) files.set(part.target, { path: part.target, lines: [] })
    const file = files.get(part.target)
    for (const line of part.diff ?? []) file.lines.push({ kind: line.kind, text: line.text ?? '' })
  }
  return [...files.values()]
}

export function turnDetails(thread) {
  const messages = thread.messages ?? []
  const last = messages.findLast(m => !m.idle)
  const asked = messages.findLast(m => m.role === 'user')
  const files = new Set()
  let added = 0, removed = 0
  for (const part of last?.parts ?? []) {
    if (!isWrite(part)) continue
    if (part.target) files.add(part.target)
    for (const line of part.diff ?? []) {
      if (line.kind === 'add') added++
      if (line.kind === 'del') removed++
    }
  }
  const recent = []
  for (let i = messages.length - 1; i >= 0 && recent.length < 3; i--) {
    if (!messages[i].idle) recent.unshift(messages[i])
  }
  const preview = recent.map(m => {
    const body = (m.parts ?? []).filter(p => p.type === 'text').map(p => p.text).join(' ')
    return body ? (m.role === 'user' ? 'You' : agentLabel(thread.agent)) + ' · ' + clip(body, 320) : ''
  }).filter(Boolean).join('\n\n')
  return { files: [...files], added, removed, preview, start: asked?.createdAt ?? last?.createdAt, elapsed: last?.elapsedMs }
}

function projectHue(path) {
  let hue = 0
  for (const c of path ?? '') hue = (hue * 31 + c.charCodeAt(0)) % 360
  return hue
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
  if (!secondScreen) return mango.chat.show(id)
  const windows = mango.stores?.byId?.('windows')
  if (windows?.openChatWindow && mango.backend?.call && !mango.stores.threads?.isBusyChat?.(id)) {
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

const modeNames = { plan: 'Plan', ask: 'Ask', edits: 'Accept edits', auto: 'Full auto' }
const editableMode = t => !t.archived && !t.parentId && (t.mode === 'ask' || t.mode === 'edits')

export function applyEditMode(store, chats, enabled) {
  const mode = enabled ? 'edits' : 'ask'
  for (const t of chats) {
    if (editableMode(t) && t.mode !== mode) store.setMode(t.id, mode)
  }
}

function settlementAction(t) {
  if (!t || t.archived || t.parentId) return null
  if (t.status === 'done') return { label: 'Mark working', icon: 'rotate-ccw', target: 'working' }
  if (['working', 'finished', 'error'].includes(t.status)) {
    return { label: 'Settle', icon: 'circle-check', target: 'done' }
  }
  return null
}

// Recheck the live chat after a menu, confirmation or cross-window round trip.
function applySettlement(mango, request) {
  const t = mango.chat.get(request.id)
  const action = settlementAction(t)
  if (!action || action.target !== request.target || t.updatedAt !== request.updatedAt) return
  mango.stores.threads.setStatus?.(t.id, request.target)
}

// Include open tabs and still-running chats even when their project has closed.
// The underlying store may also contain unrelated history from closed projects.
function localBoardChats(mango) {
  const local = new Map(mango.chat.list().map(t => [t.id, t]))
  const store = mango.stores?.threads
  const tabs = new Set([...(store?.tabs ?? []), ...(mango.stores?.byId?.('windows')?.chats ?? [])])
  for (const t of store?.threads ?? []) {
    if (tabs.has(t.id) || ['running', 'waiting', 'queued'].includes(t.status)) local.set(t.id, t)
  }
  return [...local.values()]
}

// Mango keeps each chat in one window. Share only card metadata, never
// messages, command arguments or approval handles. Actions stay with the owner.
export function windowActivity(chats, starts, allowSettle = false) {
  const rows = []
  for (const t of chats) {
    if (t.archived) continue
    const { id, title, projectPath, agent, model, updatedAt, parentId } = t
    // Derive Finished in the owner, where the outcome and read state are available.
    const status = boardStatus(t)
    rows.push({ id, title, projectPath, agent, model, updatedAt, status,
      canSettle: allowSettle && Boolean(settlementAction(t)),
      start: inPlay(t) ? starts.get(id) ?? runStart(t) : undefined,
      parentId: hasApproval(t) ? undefined : parentId })
  }
  return rows
}

export function linkWindows(mango, starts, services = {}) {
  const windows = mango.stores?.byId?.('windows')
  const peers = mango.vue.ref(new Map())
  const stale = mango.vue.ref(new Set())
  if (!windows?.self || typeof BroadcastChannel === 'undefined') return { peers, stale }
  const from = windows.self
  const channel = new BroadcastChannel('mango.mission-control.activity.v1')
  const seen = new Map()
  const local = mango.vue.computed(() => localBoardChats(mango))
  const snapshot = mango.vue.computed(() => {
    const rows = windowActivity(local.value, starts, typeof mango.stores.threads?.setStatus === 'function')
    if (services.describe) {
      const byId = new Map(local.value.map(t => [t.id,t]))
      for (const row of rows) Object.assign(row, services.describe(byId.get(row.id)))
    }
    return JSON.stringify(rows)
  })
  // Commands and previews go to a window-specific channel on demand. A command
  // is never retried automatically: re-sending a reply could duplicate a turn.
  const mailbox = new BroadcastChannel('mango.mission-control.direct.v1.' + from)
  const pending = new Map()
  const direct = (owner, packet) => {
    const out = new BroadcastChannel('mango.mission-control.direct.v1.' + owner)
    try { out.postMessage({ ...packet, from }) } finally { out.close() }
  }
  mailbox.onmessage = async ({ data }) => {
    if (!data || !seen.has(data.from)) return
    if (data.response) {
      const job = pending.get(data.key)
      if (!job || job.owner !== data.from) return
      job.finish(data.error, data.value)
      return
    }
    const result = { key: data.key, response: true }
    try {
      const chat = local.value.find(t => t.id === data.id && !t.archived)
      if (!chat || !services.command) throw Error('Chat no longer available')
      result.value = await services.command(chat, data.op, data.args)
    } catch (e) { result.error = String(e) }
    direct(data.from, result)
  }
  const request = (t, op, args) => new Promise((resolve, reject) => {
    const key = crypto.randomUUID()
    const owner = t.remoteWindow
    const finish = (error, value) => {
      clearTimeout(timer)
      pending.delete(key)
      if (error) reject(Error(error))
      else resolve(value)
    }
    const timer = setTimeout(() => finish('Window did not respond. Check the original chat.'), 7000)
    pending.set(key, { owner, finish })
    direct(owner, { key, op, args, id: t.id })
  })
  const send = (type, data) => channel.postMessage({ from, type, data })
  const publish = () => send('activity', snapshot.value)
  const forget = owner => {
    seen.delete(owner)
    stale.value.delete(owner)
    peers.value.delete(owner)
  }
  channel.onmessage = ({ data: msg }) => {
    if (!msg || msg.from === from || typeof msg.from !== 'string') return
    if (msg.type === 'hello') return publish()
    if (msg.type === 'pulse') {
      const last = seen.get(msg.from)
      if (!last) return send('hello')
      last.time = Date.now()
      stale.value.delete(msg.from)
      return
    }
    if (msg.type === 'bye') return forget(msg.from)
    if (msg.type === 'settlement' && msg.data?.owner === from && seen.has(msg.from)) {
      if (local.value.some(t => t.id === msg.data.id)) applySettlement(mango, msg.data)
      return
    }
    if (msg.type === 'show' && msg.data?.owner === from) {
      const chat = mango.chat.get(msg.data.id)
      if (chat) mango.chat.show(chat.id)
      return
    }
    if (msg.type !== 'activity' || typeof msg.data !== 'string') return
    stale.value.delete(msg.from)
    const previous = seen.get(msg.from)
    seen.set(msg.from, { time: Date.now(), snapshot: msg.data })
    if (previous?.snapshot === msg.data) return
    let rows
    try { rows = JSON.parse(msg.data) } catch { return }
    if (!Array.isArray(rows)) return
    peers.value.set(msg.from, rows.map(row => ({ ...row, remoteWindow: msg.from, messages: [] })))
  }
  // Request existing runs at startup. Periodic refresh also recovers missed
  // events after suspension and removes windows that crashed without a goodbye.
  const unwatch = mango.vue.watch(() => snapshot.value, value => send('activity', value), { immediate: true })
  send('hello')
  let pulses = 0
  const timer = setInterval(() => {
    if (++pulses % 6 === 0) publish()
    else send('pulse')
    for (const [owner, last] of seen) {
      const age = Date.now() - last.time
      if (age > 75000) forget(owner)
      else if (age > 16000) stale.value.add(owner)
    }
  }, 5000)
  const goodbye = () => send('bye')
  globalThis.addEventListener?.('pagehide', goodbye)
  mango.onDispose(() => {
    globalThis.removeEventListener?.('pagehide', goodbye)
    clearInterval(timer)
    unwatch()
    goodbye()
    channel.close()
    mailbox.close()
    for (const job of pending.values()) job.finish('Window closed')
  })
  const reveal = (owner, id) => {
    send('show', { owner, id })
    return windows.focus(owner)
  }
  return { peers, reveal, request, stale, sendSettlement: request => send('settlement', request) }
}

export function activate(mango) {
  const { defineComponent, h, ref, computed, onMounted, onUnmounted } = mango.vue
  const { Button, IconButton, Icon, ThreadDot, ProjectBadge } = mango.ui.components

  mango.theme.addStyles(CSS)

  /** The person's own view choices; kept across restarts. Settings supply the first values. */
  const view = ref({
    rates: {}, estimate: true, styles: {}, templates: [], away: true,
    deep: false, autoTags: true, showTags: true, reminder: false, oled: false, radius: 10, spacing: 10, showClock: true, showMeta: true,
    groupBy: mango.settings.get('groupBy') || 'status',
    hiddenProjects: [],
    hiddenGroups: [],
    showSummary: true,
    compact: false,
    openOnOtherDisplay: false,
    dashboard: false,
    highlights: true,
    notifications: true,
    editsForNew: false,
    showMode: false,
    size: 'Medium', projectsBar: false, privacy: false, smart: false,
    liveAction: true, diffs: true, sharedFiles: true, plans: true, previews: true, quiet: true,
    manual: false, order: {},
    sound: false,
    collapsed: ['status:working', 'status:done'],
    sort: 'urgency',
    query: '',
    showArchived: false,
    ...(mango.storage.get('view') ?? {}),
  })
  const patch = changes => {
    const next = { ...view.value, ...changes }
    view.value = next
    const saved = mango.storage.get('view') ?? {}
    mango.storage.set('view', { ...next, ...saved, ...changes, query: '' })
  }
  mango.settings.onChange((key, value) => {
    if (key === 'groupBy') patch({ groupBy: value })
  })

  const localThreads = () => mango.chat.list()
  const modesAvailable = typeof mango.stores?.threads?.setMode === 'function'
  if (modesAvailable) mango.chat.onThreadCreated?.(thread => {
    if (view.value.editsForNew) applyEditMode(mango.stores.threads, [thread], true)
  })
  const starts = new Map()
  let lastStart = 0
  for (const t of localThreads()) {
    if (t.status === 'running' || t.status === 'waiting') starts.set(t.id, runStart(t))
  }

  /** Pinned chats, by id; kept across restarts. */
  const pinned = ref(mango.storage.get('pinned') ?? [])
  const synced = (name, initial) => {
    const state = ref(mango.storage.get(name) ?? initial)
    const update = next => { state.value = next; mango.storage.set(name, next) }
    return [state, update]
  }
  const [meta, setMeta] = synced('organizer', {})
  const [windowNames, saveNames] = synced('windowNames', {})
  const [rules, saveRules] = synced('rules', [])
  const refreshShared = () => {
    pinned.value = mango.storage.get('pinned') ?? []
    meta.value = mango.storage.get('organizer') ?? {}
    windowNames.value = mango.storage.get('windowNames') ?? {}
    rules.value = mango.storage.get('rules') ?? []
  }
  const receive = e => {
    if (e.key === 'mango.plugin.mission-control.view') {
      const shared = mango.storage.get('view') ?? {}
      for (const key of ['autoTags','estimate','rates','defaultPriceModel','templates','savedViews','profiles','tagColors','styles']) {
        if (Object.hasOwn(shared,key)) view.value[key] = shared[key]
      }
    }
    if (['pinned','organizer','windowNames','rules'].some(k => e.key === 'mango.plugin.mission-control.' + k)) refreshShared()
  }
  globalThis.addEventListener?.('storage', receive)
  mango.onDispose(() => globalThis.removeEventListener?.('storage', receive))
  const editMeta = (id, fields) => {
    const latest = mango.storage.get('organizer') ?? meta.value
    setMeta({ ...latest, [id]: { ...latest[id], ...fields } })
  }
  const windowName = id => windowNames.value[id] || (id === 'main' ? 'Main' : 'Window ' + id.replace(/^w-/, ''))
  const togglePin = id => {
    pinned.value = pinned.value.includes(id) ? pinned.value.filter(p => p !== id) : [...pinned.value, id]
    mango.storage.set('pinned', pinned.value)
  }

  /** Token and cost totals per chat, summed on each draw: a turn's usage arrives after its message does. */
  // Usage events are cumulative snapshots of one turn. Mango writes the final
  // snapshot to the last reply when it handles turn-end, after the plugin hook.
  const currentUsage = ref(new Map())
  mango.chat.onAgentEvent?.((id, event) => {
    if (event.type === 'usage' && event.usage) currentUsage.value.set(id, { ...event.usage })
    if (event.type === 'turn-end') currentUsage.value.delete(id)
  })
  const historyTotals = new WeakMap()
  const dayKey = ref(new Date().toDateString())
  const statsOf = t => {
    if (t.remoteWindow) return t.stats
    if (!historyTotals.has(t)) historyTotals.set(t, computed(() => {
      void dayKey.value
      return historyStats(t)
    }))
    return withLive(historyTotals.get(t).value, currentUsage.value.get(t.id))
  }
  const usageFor = t => statsOf(t)?.all ?? blankStats()
  const selfId = mango.stores?.byId?.('windows')?.self || 'main'
  const waiting = ref(new Map()).value
  const requests = new WeakMap()
  const identified = t => {
    const approvals = pendingApprovals(t)
    return approvals.map(a => {
      if (!requests.has(a.part)) requests.set(a.part, { key: crypto.randomUUID(), time: Date.now() })
      return { ...a, ...requests.get(a.part) }
    })
  }
  const command = async (t, op, args) => {
    if (view.value.privacy || t.archived) throw Error('Chat unavailable in this window')
    if (op === 'search' && typeof args.query === 'string' && args.query.trim()) {
      return localBoardChats(mango).filter(x => !x.archived && deepMatch(x, args.query)).map(x => x.id)
    }
    if (op === 'runs') {
      return t.messages.filter(m => !m.idle && m.role === 'agent' && (m.outcome || m.usage))
        .map(m => ({ createdAt: m.createdAt, outcome: m.outcome, usage: m.usage ? { ...m.usage } : null,
          files: new Set((m.parts || []).filter(isWrite).map(part => part.target)).size, elapsedMs:m.elapsedMs })).reverse()
    }
    if (op === 'preview') return previewOf(t)
    if (op === 'approvals') return identified(t).map(({ key, title, command, reason, time }) =>
      ({ key, title, command, reason, time }))
    if (op === 'decide') {
      const a = identified(t).find(r => r.key === args.key && r.title === args.title &&
        r.reason === args.reason && r.command === args.command)
      if (!a || typeof args.allow !== 'boolean' || !decideApproval(mango, t.id, a, args.allow)) {
        throw Error('Approval changed. Refresh the preview.')
      }
      return true
    }
    if (t.parentId) throw Error('Open the parent chat')
    if (op === 'stop' && inPlay(t) && args.start === (starts.get(t.id) ?? runStart(t))) {
      mango.chat.stop(t.id)
      return true
    }
    if (op === 'read' && boardStatus(t) === 'finished' && t.updatedAt === args.updatedAt) {
      t.seen = true
      mango.stores.threads.persist(t.id)
      return true
    }
    if (op === 'reply' && typeof args.text === 'string' && args.text.trim() && boardStatus(t) !== 'waiting') {
      void Promise.resolve(mango.chat.send(t.id, args.text)).catch(error => mango.ui.toast({ title: 'Send failed', body: String(error), kind: 'error' }))
      return true
    }
    throw Error('The chat changed. Check its current status.')
  }
  // Cache per chat so usage updates don't reclassify the whole board.
  const detected = new WeakMap()
  const topicCheck = ref(0)
  const topicOf = t => {
    if (!view.value.autoTags || view.value.privacy) return undefined
    if (t.remoteWindow) return t.topic
    if (!detected.has(t)) detected.set(t, computed(() => {
      if (inPlay(t)) void topicCheck.value
      return detectTopic(t)
    }))
    return detected.get(t).value
  }
  const { peers, reveal, sendSettlement, request, stale } = linkWindows(mango, starts, {
    command,
    describe: t => ({
      topic: meta.value[t.id]?.autoTags === false ? undefined : topicOf(t), stats: statsOf(t), lastFiles: new Set(t.messages?.at(-1)?.parts?.filter(isWrite).map(p=>p.target).filter(Boolean)).size, direct: !view.value.privacy, waitSince: waiting.get(t.id),
      approvalCount: inPlay(t) ? pendingApprovals(t).length : 0,
    }),
  })
  const merged = computed(() => {
    const byId = new Map(localBoardChats(mango).map(t => [t.id,t]))
    for (const rows of peers.value.values()) {
      for (const row of rows) if (!byId.has(row.id)) byId.set(row.id, row)
    }
    return [...byId.values()]
  })
  const threads = () => merged.value
  const mangoTitle = id => threads().find(t => t.id === id)?.title || 'Untitled chat'
  const totalUsage = (thread, children = []) => children.reduce((sum, c) => addUsage(sum, usageFor(c)), usageFor(thread))

  // Reaching into Mango's stores has no stability promise: use what is there, and nothing when it moved.
  const liveOf = id => mango.stores?.threads?.live?.[id]
  const canDecide = () => typeof mango.stores?.threads?.resolveApproval === 'function'
  const canAnswer = () => typeof mango.stores?.threads?.answerQuestion === 'function'

  const notes = ref(mango.storage.get('notes') ?? {})
  const editNote = async thread => {
    const value = await mango.ui.prompt({
      title: 'Private board note',
      body: 'Saved locally in Mission Control. Clear the text to remove it. Never sent to the agent.',
      value: notes.value[thread.id] ?? '',
      placeholder: 'Next step or reminder',
    })
    if (typeof value !== 'string') return
    const next = { ...notes.value }
    if (value.trim()) next[thread.id] = value.trim()
    else delete next[thread.id]
    try {
      mango.storage.set('notes', next)
      notes.value = next
    } catch { mango.ui.toast({ title: 'Could not save note', kind: 'error' }) }
  }

  const dismissed = ref(new Set())
  let audio
  const chime = status => {
    try {
      audio ??= new AudioContext()
      void audio.resume().catch(() => {})
      const tone = audio.createOscillator()
      const gain = audio.createGain()
      tone.frequency.value = status === 'error' ? 294 : 660
      gain.gain.setValueAtTime(0.035, audio.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.22)
      tone.connect(gain).connect(audio.destination)
      tone.start()
      tone.stop(audio.currentTime + 0.23)
    } catch { /* Audio may be unavailable in the host. */ }
  }

  // Sequences stay in the window that started them. Only an observed successful
  // reply unlocks the following prompt. A restart never sends saved prompts.
  const sequences = ref(new Map())
  let disposed = false
  const queueRun = async (id, prompts) => {
    if (sequences.value.has(id)) return
    const job = { pending: prompts.slice(), total: prompts.length, cancelled: false }
    sequences.value.set(id, job)
    const current = sequences.value.get(id)
    try {
      while (!current.cancelled && !disposed && current.pending.length) {
        const chat = mango.chat.get(id)
        if (!chat || chat.archived || chat.parentId || inPlay(chat)) throw Error('Chat is unavailable')
        const before = chat.messages.at(-1)
        const text = current.pending.shift()
        await mango.chat.send(id, text)
        const last = mango.chat.get(id)?.messages?.at(-1)
        if (!last || last === before || last.role !== 'agent' || last.outcome !== 'done' || last.idle) {
          if (current.pending.length) throw Error('No successful reply. Remaining tasks were cancelled.')
          break
        }
      }
    } catch (e) {
      if (!disposed) mango.ui.toast({ title: 'Queue stopped', body: String(e), kind: 'warning' })
    } finally { sequences.value.delete(id) }
  }
  const clock = ref(Date.now())
  const reminderSent = new Set()
  const settledKey = 'settledAt-' + selfId
  const settledAt = mango.storage.get(settledKey) ?? {}
  const ruleRuns = new Set()
  const waitStart = t => t.waitSince || waiting.get(t.id) || t.updatedAt || clock.value
  const tagChat = (id, tag) => {
    const tags = meta.value[id]?.tags ?? []
    if (tag && !tags.includes(tag)) editMeta(id, { tags: [...tags, tag] })
  }
  const runRules = (t, trigger, since = Date.now()) => {
    if (!t || t.archived || t.parentId || t.remoteWindow) return
    for (const rule of rules.value) {
      if (!rule.enabled || rule.trigger !== trigger || (rule.project && rule.project !== t.projectPath)) continue
      if (rule.contains && !t.title?.toLowerCase().includes(rule.contains.toLowerCase())) continue
      const key = JSON.stringify([rule.id, t.id, since])
      if (ruleRuns.has(key) || Date.now() - since < rule.minutes * 60000) continue
      ruleRuns.add(key)
      if (rule.operation === 'tag') tagChat(t.id, rule.tag)
      if (rule.operation === 'pin' && !pinned.value.includes(t.id)) togglePin(t.id)
      if (rule.operation === 'archive' && trigger === 'settled' && t.status === 'done' && rule.minutes >= 1440) {
        mango.stores.threads.archive(t.id)
      }
      if (rule.operation === 'notify' && view.value.notifications && !view.value.privacy &&
          ['finished','waiting','error'].includes(trigger) && !(trigger === 'finished' && view.value.smart)) tell(t.id, trigger)
    }
  }
  const monitor = () => {
    clock.value = Date.now()
    dayKey.value = new Date(clock.value).toDateString()
    let changed = false
    for (const t of localBoardChats(mango)) {
      if (t.status === 'done' && !t.archived) {
        if (!settledAt[t.id]) { settledAt[t.id] = clock.value; changed = true }
        runRules(t, 'settled', settledAt[t.id])
      } else if (settledAt[t.id]) { delete settledAt[t.id]; changed = true }
      if (inPlay(t) && boardStatus(t) === 'waiting') {
        if (!waiting.has(t.id)) waiting.set(t.id, clock.value)
        runRules(t, 'waiting', waiting.get(t.id))
        if (view.value.notifications && view.value.reminder && !view.value.privacy &&
            clock.value - waiting.get(t.id) >= 300000 && !reminderSent.has(t.id)) {
          reminderSent.add(t.id)
          chime('waiting')
        }
      } else {
        waiting.delete(t.id)
        reminderSent.delete(t.id)
      }
    }
    if (changed) mango.storage.set(settledKey, settledAt)
  }
  const awaySince = ref(null)
  const awayKey = 'away-' + selfId
  const leaving = () => mango.storage.set(awayKey, Date.now())
  const back = () => {
    const at = mango.storage.get(awayKey)
    if (at && Date.now() - at >= 60000 && view.value.away) awaySince.value = at
    mango.storage.set(awayKey, null)
  }
  if (typeof window !== 'undefined') {
    const timer = setInterval(monitor, 10000)
    mango.onDispose(() => { clearInterval(timer); disposed = true })
  }

  /* ---- the board */

  const Board = defineComponent({
    setup() {
      // Relative times ("4m") need a clock; the chats themselves are reactive on their own.
      const now = ref(Date.now())
      let timer
      onMounted(() => {
        // Refresh active chats already cached by the window bridge before this board opened.
        topicCheck.value++
        back()
        window.addEventListener('blur', leaving)
        window.addEventListener('focus', back)
        timer = setInterval(() => { now.value = Date.now() }, 1000)
      })
      onUnmounted(() => {
        leaving()
        window.removeEventListener('blur', leaving)
        window.removeEventListener('focus', back)
        clearInterval(timer)
      })

      // Isolate per-second clock updates from card rendering and history scans.
      const Clock = defineComponent({
        props: ['start', 'updated', 'running'],
        setup(props) {
          return () => {
            const age = now.value - props.updated
            const quiet = view.value.quiet && props.running && age >= 300000
            const time = props.running && props.start ? duration(now.value - props.start)
              : age < 60000 ? Math.max(0, Math.floor(age / 1000)) + 's ago' : ago(props.updated, now.value)
            return h('span', { class: ['mc-time', quiet && 'mc-quiet'], title: props.running ? 'Time since last request' : 'Last activity' },
              quiet ? time + ' · quiet ' + ago(props.updated, now.value) : time)
          }
        },
      })
      const projectPaths = computed(() => [...new Set([...mango.workspace.openProjects(), ...threads().map(t => t.projectPath)])])
      const labels = computed(() => projectLabels(projectPaths.value))
      const windowFilter = ref('')
      const inWindow = t => !windowFilter.value || (t.remoteWindow || selfId) === windowFilter.value
      const tagFilter = ref('')
      const priorityFilter = ref('')
      const asleep = t => !inPlay(t) && (meta.value[t.id]?.until ?? 0) > clock.value
      const organized = computed(() => Object.fromEntries(threads().map(t => {
        const saved = meta.value[t.id]
        const topic = saved?.autoTags === false ? undefined : topicOf(t)
        return [t.id, { ...saved, tags: chatTags(saved?.tags, topic) }]
      })))
      const availableTags = computed(() => [...new Set(Object.values(organized.value).flatMap(m => m.tags))].sort())
      const filtered = t => inWindow(t) && !asleep(t) &&
        (!tagFilter.value || organized.value[t.id].tags.includes(tagFilter.value)) &&
        (!priorityFilter.value || (meta.value[t.id]?.priority || 'Normal') === priorityFilter.value)
      const remoteMatches = ref(new Set())
      mango.vue.watch?.(() => [view.value.deep, view.value.privacy, view.value.query, ...peers.value.keys()], ([deep, privacy, query], _, cleanup) => {
        remoteMatches.value = new Set()
        if (!deep || privacy || !query.trim()) return
        let live = true
        const delay = setTimeout(async () => {
          const sources = [...peers.value.values()].map(rows=>rows.find(t=>t.direct)).filter(Boolean)
          const ids = await Promise.all(sources.map(t=>request(t,'search',{query}).catch(()=>[])))
          if (live) remoteMatches.value = new Set(ids.flat())
        }, 250)
        cleanup(() => { live = false; clearTimeout(delay) })
      }, { immediate:true })
      const columns = computed(() =>
        buildBoard({
          threads: threads().filter(t => filtered(t) && !dismissed.value.has(t.id) && !dismissed.value.has(t.parentId)),
          starts,
          groupBy: view.value.groupBy,
          hiddenProjects: view.value.hiddenProjects,
          query: view.value.query,
          notes: notes.value, organizer: organized.value, deep: view.value.deep, waitTime: waitStart, remoteMatches: remoteMatches.value,
          showArchived: view.value.showArchived,
          showSubagents: Boolean(mango.settings.get('showSubagents')),
          openProjects: windowFilter.value && windowFilter.value !== selfId ? [] : mango.workspace.openProjects(),
          pinned: pinned.value,
          sort: view.value.sort,
          hiddenGroups: view.value.hiddenGroups,
        }),
      )
      const focus = ref('all')
      const visible = computed(() => columns.value.filter(c => !c.hidden))
      const dashboard = computed(() => filterCards(visible.value, pinned.value, focus.value))

      const period = ref('all')
      const scopedChats = computed(() => threads().filter(t => inWindow(t) && !view.value.hiddenProjects.includes(t.projectPath)))
      const rates = computed(() => {
        if (!view.value.estimate) return {}
        const list = { ...standardRates, ...view.value.rates }
        if (view.value.defaultPriceModel) list.default = list[view.value.defaultPriceModel]
        return list
      })
      const totals = computed(() => boardStats(scopedChats.value, statsOf, period.value, rates.value))
      const usageOpen = ref(false)
      const breakdown = ref('projects')
      const editRate = async model => {
        const rates = { ...view.value.rates }
        const previous = rates[model] || standardRates[model]
        const raw = await mango.ui.prompt({
          title: 'Codex estimate · ' + model, body: 'USD per million input and output tokens, separated by a space. Clear to restore the default. Applies to unpriced usage grouped by current model.',
          placeholder: 'Input Output', value: previous ? previous.input + ' ' + previous.output : '',
        })
        if (typeof raw !== 'string') return
        if (!raw.trim()) delete rates[model]
        else {
          const values = raw.trim().split(/\s+/).map(v => Number(v.replace(',', '.')))
          if (values.length !== 2 || values.some(x => !Number.isFinite(x) || x < 0)) return failed('Enter two non-negative rates')
          rates[model] = { input: values[0], output: values[1] }
        }
        patch({ rates, ...(model === 'default' ? {defaultPriceModel:''} : {}) })
      }
      const usagePanel = usage => {
        const rows = [...usage[breakdown.value]].sort((a,b) => b[1].tokens - a[1].tokens)
        const models = [...new Set(scopedChats.value.filter(t => t.agent === 'codex' && t.model).map(t => t.model))]
        const title = { projects: 'Project', agents: 'Agent', models: 'Current model', chats: 'Chat' }[breakdown.value]
        const name = key => breakdown.value === 'projects' ? labels.value.get(key) :
          breakdown.value === 'chats' ? mangoTitle(key) : key
        const metrics = row => [
          row.tokens.toLocaleString(), costText(row.costUsd), row.pricedByRate ? estimateText(row.estimated, costText) : '—',
          (row.unpriced - row.pricedByRate).toLocaleString(), row.turns, row.turns ? Math.round(row.ok * 100 / row.turns) + '%' : '—',
          row.timed ? duration(row.ms / row.timed) : '—', row.files,
        ]
        return h('section', { class: 'mc-breakdown', 'aria-label': 'Usage breakdown' }, [
          h('div', { class: 'mc-line' }, [
            seg(Object.entries(periods), period.value, key => { period.value = key }),
            seg([['projects','Projects'],['models','Current models'],['agents','Agents'],['chats','Chats']], breakdown.value, key => { breakdown.value = key }),
            toggleStyle('API estimates','estimate'),
            models.includes('default') && view.value.estimate ? h('label',{},[
              'Codex default ',h('select',{ class:'mc-filter', value:view.value.defaultPriceModel || '',
                onChange:e=>patch({defaultPriceModel:e.target.value}) },
                [h('option',{value:''},'Choose model…'), ...Object.keys(standardRates).map(id=>h('option',{value:id},id))]),
            ]) : null,
            models.length && view.value.estimate ? action('Codex rates…', e => mango.ui.contextMenu(e.currentTarget, models.map(model => ({
              label: model, checked: Boolean(rates.value[model]), onSelect: () => editRate(model),
            })))) : null,
          ]),
          rows.length ? h('table', {}, [
            h('thead', {}, h('tr', {}, [title,'Tokens','Reported','Estimate','Unpriced tokens','Runs','Success','Avg time','File edits'].map(x => h('th', {}, x)))),
            h('tbody', {}, [...rows, [null, usage]].map(([key,row]) => h('tr', { key }, [
              h('th', { scope: 'row' }, key == null ? 'Total' :
                breakdown.value === 'chats' ? action(name(key) + ' ›', () => showRuns(editing(key))) : name(key)),
              ...metrics(row).map(x => h('td', {}, String(x))),
            ]))),
          ]) : h('small', {}, 'No usage reported for this period.'),
          h('small', {}, 'Selected projects and windows · Current model per chat · File counts per turn. Estimates use standard short-context API rates or your overrides for Codex. Cache discounts, long-context pricing and subscription billing are not included.'),
        ])
      }
      const selectProject = path => patch({ hiddenProjects: path == null ? [] : projectPaths.value.filter(p => p !== path) })
      const quickReply = async (thread, previous = '') => {
        const text = await mango.ui.prompt({
          value: previous, title: (previous ? 'Repeat text only · ' : 'Reply to ') + (thread.title || 'Untitled chat'),
          body: 'Confirm to send to ' + labels.value.get(thread.projectPath) + '.',
          placeholder: 'Message for the agent',
        })
        if (!text?.trim()) return
        try {
          if (thread.remoteWindow) await request(thread, 'reply', { text: text.trim() })
          else await mango.chat.send(thread.id, text.trim())
        } catch (error) {
          mango.ui.toast({ title: 'Could not send reply', body: String(error), kind: 'error' })
        }
      }
      const markRead = thread => {
        const store = mango.stores?.threads
        if (thread.remoteWindow && thread.direct) return request(thread, 'read', { updatedAt: thread.updatedAt }).catch(failed)
        if (thread.remoteWindow || boardStatus(thread) !== 'finished' || !store?.persist) return
        thread.seen = true
        store.persist(thread.id)
      }
      const action = (label, run) => h('button', {
        type: 'button', class: 'mc-action', onClick: e => { e.stopPropagation(); run(e) },
      }, label)
      const opening = new Set()
      const open = async id => {
        if (opening.has(id)) return
        opening.add(id)
        try {
          const remote = threads().find(t => t.id === id)?.remoteWindow
          if (remote) return await reveal(remote, id)
          await openChat(mango, id, view.value.openOnOtherDisplay)
        } finally {
          opening.delete(id)
        }
      }

      const stop = thread => thread.remoteWindow ? request(thread, 'stop', { start: thread.start }).catch(failed) : mango.chat.stop(thread.id)
      const rename = async thread => {
        const title = await mango.ui.prompt({ title: 'Rename chat', value: thread.title })
        if (title && title.trim()) mango.chat.rename(thread.id, title.trim())
      }
      const newChat = projectPath => {
        const visiblePaths = mango.workspace.openProjects().filter(p => !view.value.hiddenProjects.includes(p))
        const path = projectPath ?? (visiblePaths.length === 1 ? visiblePaths[0] : mango.workspace.activeProject())
        if (!path) return mango.ui.toast({ title: 'Open a project first', kind: 'warning' })
        mango.chat.create({ projectPath: path })
      }
      const decide = (thread, approval, allow) => {
        try {
          if (!decideApproval(mango, thread.id, approval, allow)) {
            mango.ui.toast({ title: 'This request changed or was already answered', kind: 'warning' })
          }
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

      const store = mango.stores?.threads
      const undo = ref(null)
      const settlement = t => {
        if (t.remoteWindow ? !t.canSettle : typeof store?.setStatus !== 'function') return null
        const option = settlementAction(t)
        if (!option) return null
        const request = { owner: t.remoteWindow, id: t.id, updatedAt: t.updatedAt, target: option.target }
        return {
          ...option,
          onSelect: () => {
            if (request.owner) sendSettlement(request)
            else applySettlement(mango, request)
            if (option.target === 'done') undo.value = { id: t.id, until: Date.now() + 15000 }
          },
        }
      }
      const settleButton = option => option ? h('span', { class: 'mc-settle' },
        h(IconButton, {
          label: option.label, size: 'sm',
          title: option.target === 'done' ? 'Settle and close chat tab' : 'Mark working',
          onClick: e => { e.stopPropagation(); option.onSelect() },
        }, () => h(Icon, { icon: option.icon }))) : null
      const picked = ref(new Set())
      const togglePick = id => picked.value.has(id) ? picked.value.delete(id) : picked.value.add(id)
      const failed = error => mango.ui.toast({ title: 'Action failed', body: String(error), kind: 'error' })
      const targetNames = chats => chats.map(t => labels.value.get(t.projectPath) + ' · ' + t.title).join('\n')
      const confirm = (title, chats) => mango.ui.confirm({ title, body: targetNames(chats) })
      const batch = async (label, chats, run) => {
        if (!chats.length || !await confirm(label + ' · ' + chats.length, chats)) return
        const results = await Promise.allSettled(chats.map(async t => run(t)))
        picked.value.clear()
        results.forEach((result, i) => {
          if (result.status === 'rejected') { togglePick(chats[i].id); failed(result.reason) }
        })
      }
      const broadcast = async chats => {
        const text = await mango.ui.prompt({ title: 'Message ' + chats.length + ' chats', body: targetNames(chats) })
        if (text?.trim()) await batch('Send “' + clip(text, 80) + '”', chats, t => mango.chat.send(t.id, text.trim()))
      }
      const permissions = (anchor, chats) => mango.ui.contextMenu(anchor,
        Object.entries(modeNames).map(([mode, label]) => ({
          label, icon: { plan: 'clipboard-list', ask: 'message-circle-question', edits: 'file-pen', auto: 'zap' }[mode],
          checked: chats.every(t => t.mode === mode),
          onSelect: () => batch('Set permission mode to ' + label, chats, t => store.setMode(t.id, mode)),
        })))
      const modelMenu = (anchor, t) => {
        const models = mango.stores.byId?.('models')?.list(t.agent, t.projectPath) ?? []
        if (!models.length) return failed('No models available for this agent')
        mango.ui.contextMenu(anchor, models.map(m => ({
          label: m.label || m.id, icon: 'cpu', checked: t.model === m.id,
          onSelect: () => store.setModel(t.id, m.id, m.efforts),
        })))
      }
      const preset = async t => {
        const { agent, model, mode, projectPath } = t
        if (await mango.ui.confirm({ title: 'Set defaults for new chats in ' + labels.value.get(projectPath) + '?',
          body: [agentLabel(agent), model, modeNames[mode]].join(' · ') })) {
          mango.stores.workspace.setProjectPref(projectPath, { agent, model, mode })
        }
      }
      const lastRequest = t => t.messages?.findLast(m => m.role === 'user' && !m.fromAgent)?.parts
        ?.filter(p => p.type === 'text').map(p => p.text).join('\n')
      const idle = t => !['waiting', 'queued', 'running'].includes(t.status) && !hasApproval(t)
      const bulkBar = chats => {
        const writable = chats.filter(t => !t.parentId && !t.archived)
        const busy = writable.filter(t => !idle(t))
        const inactive = writable.filter(idle)
        const changes = new Map(inactive.map(t => [t, settlement(t)]))
        const settle = inactive.filter(t => changes.get(t)?.target === 'done')
        const reopen = inactive.filter(t => changes.get(t)?.target === 'working')
        const finished = chats.filter(t => boardStatus(t) === 'finished')
        const recipients = writable.filter(t => boardStatus(t) !== 'waiting')
        return h('div', { class: 'mc-chips' }, [
          chats.length + ' selected',
          busy.length ? action('Stop ' + busy.length, () => batch('Stop', busy, stop)) : null,
          settle.length ? action('Settle ' + settle.length, () => batch('Settle and close tabs', settle, t => changes.get(t).onSelect())) : null,
          reopen.length ? action('Mark working ' + reopen.length, () => batch('Mark working', reopen, t => changes.get(t).onSelect())) : null,
          inactive.length ? action('Archive ' + inactive.length, () => batch('Archive', inactive, t => store.archive(t.id))) : null,
          finished.length ? action('Mark read', () => finished.forEach(markRead)) : null,
          writable.length ? action('Permissions', e => permissions(e.currentTarget, writable)) : null,
          recipients.length ? action('Message ' + recipients.length, () => broadcast(recipients)) : null,
          action('Clear', () => picked.value.clear()),
        ])
      }
      const dragging = ref(null)
      const settingsTab = ref('Cards')
      const palette = ref(null)
      const cursor = ref(0)
      const listId = 'mc-commands-' + Math.random().toString(36).slice(2)
      let returnFocus
      const closePalette = () => {
        palette.value = null
        returnFocus?.focus()
        returnFocus = null
      }
      const togglePalette = target => {
        if (palette.value !== null) return closePalette()
        usageOpen.value = false
        displayOpen.value = false
        returnFocus = target
        cursor.value = 0
        palette.value = ''
      }
      const paletteView = chats => {
        const options = [
          ['New chat', () => newChat()],
          ['Select visible chats', () => { picked.value = new Set(chats.filter(t => !t.remoteWindow).map(t => t.id)) }],
          ['Mark visible results read', () => chats.filter(t => boardStatus(t) === 'finished').forEach(markRead)],
          ['Display settings', () => { patch({ dashboard: false }); displayOpen.value = true }],
          ['Toggle privacy', () => patch({ privacy: !view.value.privacy })],
          ['Toggle dashboard', () => patch({ dashboard: !view.value.dashboard })],
          ...boardActions(chats),
          ...savedViews.value.map(entry => ['View · ' + entry.name, () => loadView(entry)]),
          ...chats.map(t => [labels.value.get(t.projectPath) + ' · ' + t.title, () => open(t.id)]),
        ].filter(([name]) => name.toLowerCase().includes(palette.value.trim().toLowerCase())).slice(0, 20)
        const choose = run => { closePalette(); run() }
        const index = Math.min(cursor.value, options.length - 1)
        const navigate = e => {
          if (e.isComposing || !['ArrowUp', 'ArrowDown', 'Enter'].includes(e.key)) return
          e.preventDefault()
          e.stopPropagation()
          if (!options.length) return
          if (e.key === 'Enter') {
            if (!e.repeat) choose(options[index][1])
            return
          }
          cursor.value = (index + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
          const list = e.target.closest('.mc-palette').querySelector('[role=listbox]')
          list.children[cursor.value]?.scrollIntoView({ block: 'nearest' })
        }
        return h('div', { class: 'mc-palette' }, [
          h('div', { class: 'mc-palette-top' }, [
            h('input', { class: 'mc-search', placeholder: 'Search chats or actions', onVnodeMounted: v => v.el.focus(),
              role: 'combobox', 'aria-label': 'Chats and actions', 'aria-expanded': 'true', 'aria-controls': listId,
              'aria-activedescendant': index >= 0 ? listId + '-' + index : undefined,
              autocomplete: 'off', value: palette.value, onKeydown: navigate,
              onInput: e => {
                cursor.value = 0
                palette.value = e.target.value
                e.target.closest('.mc-palette').querySelector('[role=listbox]').scrollTop = 0
              } }),
            action('Close', closePalette),
          ]),
          h('small', {}, '↑ ↓ Navigate · Enter Run · Esc Close   / Filter board · Space Select card · Ctrl/Cmd K Commands'),
          h('div', { id: listId, role: 'listbox', 'aria-label': 'Matches' }, options.map(([name, run], i) =>
            h('button', { type: 'button', class: 'mc-action', id: listId + '-' + i, role: 'option', tabindex: -1,
              'aria-selected': String(i === index), onClick: () => choose(run) }, name))),
          options.length ? null : h('small', { role: 'status' }, 'No matches. Try another chat, project or command.'),
        ])
      }

      // The board uses one transient dialog. Its data is discarded on close.
      const pane = ref(null)
      const closePane = () => { pane.value = null }
      const showPane = (kind, title, data = {}) => { pane.value = { kind, title, ...data } }
      const line = (...children) => h('div', { class: 'mc-line' }, children)
      const field = (label, obj, key, multi = false, hint = '') => h('label', { class: 'mc-field' }, [
        label, h(multi ? 'textarea' : 'input', { value: obj[key] || '', rows: 4, placeholder: hint,
          onInput: e => { obj[key] = e.target.value } }),
      ])
      const choose = (label, obj, key, choices) => h('label', { class: 'mc-field' }, [
        label, h('select', { value: obj[key], onChange: e => { obj[key] = e.target.value } },
          choices.map(([id,name]) => h('option', { value: id }, name))),
      ])
      const range = (label, key, min, max) => h('label', {}, [
        label + ' · ' + view.value[key], h('input', { type: 'range', min, max, value: view.value[key],
          onInput: e => patch({ [key]: Number(e.target.value) }) }),
      ])
      const options = list => list.map(x => [x,x])
      const editing = id => threads().find(t => t.id === id)
      const openPreview = async (t, ids = [], index = 0) => {
        if (!t) return closePane()
        showPane('preview', t.title || 'Untitled chat', { id: t.id, ids, index, updatedAt:t.updatedAt, reply: '', loading: true })
        const p = pane.value
        try {
          const fetch = op => t.remoteWindow ? request(t, op) : command(t, op)
          const [data, approvals] = await Promise.all([fetch('preview'), fetch('approvals')])
          Object.assign(p, data, { approvals })
        } catch (e) { p.error = String(e) }
        finally { p.loading = false }
      }
      const previewView = p => {
        const t = editing(p.id)
        if (!t) return ['Chat no longer available.']
        const next = () => {
          const index = p.ids.findIndex((id, i) => i > p.index && editing(id) && boardStatus(editing(id)) === 'finished')
          if (index < 0) closePane()
          else openPreview(editing(p.ids[index]), p.ids, index)
        }
        const operate = async (op, args, done) => {
          if (p.busy) return
          p.busy = true
          try {
            if (t.remoteWindow) await request(t, op, args)
            else await command(t, op, args)
            if (pane.value === p) done()
          } catch (e) { p.error = String(e) }
          finally { p.busy = false }
        }
        const option = settlement(t)
        return [
          line(labels.value.get(t.projectPath), windowName(t.remoteWindow || selfId),
            p.ids.length ? (p.index + 1) + ' / ' + p.ids.length : '',
            action('Open chat', () => { closePane(); open(t.id) }),
            action('Refresh', () => openPreview(t, p.ids, p.index))),
          p.loading ? 'Loading…' : null,
          ...((p.approvals || []).map(a => h('div', { class: 'mc-approval selectable', key: a.key }, [
            h('strong', {}, [approvalType(a) + ' · ', h(Clock, { start: a.time, running: true })]),
            h('div', {}, a.title), h('pre', {}, a.command), h('div', {}, a.reason),
            ...[true,false].map(allow => action(allow ? 'Allow' : 'Deny', () =>
              operate('decide', { ...a, allow }, () => { p.approvals = p.approvals.filter(x => x.key !== a.key) }))),
          ]))),
          ...(p.recent || []).map(m => h('div', { class: 'mc-message selectable' }, [
            h('b', {}, m.role === 'user' ? 'You' : agentLabel(t.agent)), h('div', {}, m.text),
          ])),
          ...(p.files || []).map(f => h('details', { class: 'mc-message selectable' }, [
            h('summary', {}, f.path),
            h('pre', {}, f.lines.map(l => (l.kind === 'del' ? '− ' : l.kind === 'add' ? '+ ' : '  ') + l.text).join('\n') || 'No line details reported.'),
          ])),
          !t.parentId && !t.archived && boardStatus(t) !== 'waiting' ? field('Reply', p, 'reply', true) : null,
          line(p.reply.trim() ? action('Send reply', () => operate('reply', { text: p.reply.trim() }, next)) : null,
            boardStatus(t) === 'finished' && t.updatedAt === p.updatedAt ? action('Mark read', () => operate('read', { updatedAt: p.updatedAt }, next)) : null,
            option && t.updatedAt === p.updatedAt ? action(option.label, () => { option.onSelect(); next() }) : null,
            p.ids.length ? action('Skip', next) : null),
        ]
      }
      const organize = t => {
        const m = meta.value[t.id]
        showPane('organize','Organize chat', {
          id:t.id, chatTitle:t.title, tags:(m?.tags ?? []).join(', '), autoTags:m?.autoTags !== false,
          priority:m?.priority ?? 'Normal', snooze:'keep', search:'',
        })
      }
      const tagColor = tag => view.value.tagColors?.[tag] || colors[projectHue(tag) % colors.length]
      const tagOptions = computed(() => [...new Set([...availableTags.value, ...tagPresets])])
      const addTags = p => {
        for (const tag of parseTags(p.search)) {
          const label = tagOptions.value.find(t => t.toLowerCase() === tag.toLowerCase()) ?? tag
          p.tags = chatTags(parseTags(p.tags), label).join(', ')
        }
        p.search = ''
      }
      const tagPicker = (p, single = false) => {
        const key = single ? 'tag' : 'search'
        const query = (p[key] || '').trim().toLowerCase()
        const selected = single ? [] : parseTags(p.tags).map(t => t.toLowerCase())
        const matches = tagOptions.value.filter(tag => !selected.includes(tag.toLowerCase()) && tag.toLowerCase().includes(query))
        const pick = label => {
          p[key] = label
          if (!single) addTags(p)
          p.browse = false
        }
        return h('div', { class:'mc-tag-picker', onFocusout:e => {
          if (!e.currentTarget.contains(e.relatedTarget)) p.browse = false
        } }, [
          h('div', { class:'mc-tag-input' }, [
            h('input', { value:p[key], 'aria-label':single ? 'Tag' : 'Add tag', placeholder:'Find or create a tag…',
              onFocus:()=>{p.browse=true}, onClick:()=>{p.browse=true},
              onInput:e=>{p[key]=e.target.value; p.browse=true},
              onKeydown:e=>{
                if (e.isComposing) return
                if (e.key === 'Escape' && p.browse) { e.preventDefault(); p.browse=false; if (!single) p.search='' }
                if (e.key === 'ArrowDown' && p.browse && matches.length) {
                  e.preventDefault()
                  e.target.closest('.mc-tag-picker').querySelector('.mc-tag-list button')?.focus()
                }
                if (e.key === 'Enter' && query) { e.preventDefault(); pick(p[key].trim()) }
              },
            }),
            !single && query ? action('Add',()=>pick(p.search.trim())) : null,
          ]),
          p.browse && matches.length ? h('div', { class:'mc-tag-list' }, matches.map(tag =>
            h('button', { type:'button', key:tag, onClick:()=>pick(tag),
              onMousedown:e=>e.preventDefault(),
              onKeydown:e=>{
                if (!['ArrowDown','ArrowUp','Escape'].includes(e.key)) return
                e.preventDefault()
                const adjacent = e.key==='ArrowDown' ? e.target.nextElementSibling : e.target.previousElementSibling
                if (e.key==='Escape' || !adjacent && e.key==='ArrowUp') {
                  e.target.closest('.mc-tag-picker').querySelector('input').focus()
                  if (e.key==='Escape') p.browse=false
                } else adjacent?.focus()
              }, style:{'--tag-color':tagColor(tag)} }, tag))) : null,
        ])
      }
      const organizeView = p => {
        const t = editing(p.id)
        const topic = t && topicOf(t)
        const manual = parseTags(p.tags)
        const tags = chatTags(manual, p.autoTags && topic)
        return [
          h('div',{ class:'mc-meta', title:p.chatTitle },p.chatTitle),
          line(h('strong',{},'Tags'), h('span',{class:'mc-spacer'}),
            view.value.autoTags ? h('label',{class:'mc-auto'},[
              h('input',{type:'checkbox',checked:p.autoTags,onChange:e=>{p.autoTags=e.target.checked}}),'Auto-detect',
            ]) : null),
          tags.length ? line(...tags.map(tag => {
            const auto = !manual.includes(tag)
            return h('button',{ type:'button', key:tag, class:'mc-tag', style:{color:tagColor(tag)},
              title:auto ? 'Remove and turn off auto-detection for this chat' : 'Remove tag',
              'aria-label':'Remove ' + tag,
              onClick:()=>{
                if (topic?.toLowerCase() === tag.toLowerCase()) p.autoTags=false
                if (!auto) p.tags=toggleTag(p.tags,tag)
              },
            }, tag + (auto ? ' · auto' : '') + '  ×')
          })) : null,
          tagPicker(p),
          h('div',{class:'mc-organize-fields'},[
            choose('Priority',p,'priority',options(priorities)),
            choose('Snooze until',p,'snooze',[['keep','Keep current'],['0','Show now'],['15','15 minutes'],['60','1 hour'],['tomorrow','Tomorrow at 09:00']]),
          ]),
          p.snooze !== 'keep' && p.snooze !== '0' ? h('small',{},'Active chats stay visible. A new run cancels snooze.') : null,
          action('Save', () => {
            addTags(p)
            const tomorrow = new Date()
            tomorrow.setDate(tomorrow.getDate()+1)
            tomorrow.setHours(9,0,0,0)
            const until = p.snooze === 'tomorrow' ? tomorrow.getTime() : Number(p.snooze) ? Date.now() + Number(p.snooze)*60000 : 0
            editMeta(p.id, { priority:p.priority, tags:parseTags(p.tags), autoTags:p.autoTags,
              ...(p.snooze === 'keep' ? {} : { until }) })
            closePane()
          }),
        ]
      }
      const taskView = p => {
        const t = editing(p.id)
        if (!t) return ['Chat unavailable']
        const prompts = p.tasks.split(/\n---\s*\n/).map(x => x.trim()).filter(Boolean)
        return [
          field('Separate prompts with a line containing ---',p,'tasks',true,'First task\n---\nNext task'),
          h('small', {}, 'Starts immediately. Subsequent tasks run after a successful reply. Closing Mango discards pending tasks.'),
          prompts.length && idle(t) ? action('Start ' + prompts.length + ' tasks', () => {
            closePane()
            void queueRun(t.id, prompts)
          }) : 'Enter a task in an idle chat.',
        ]
      }
      const templateView = p => {
        const t = editing(p.id)
        if (t) return [
          field('Template name',p,'name'), field('Prompt',p,'prompt',true),
          line(agentLabel(t.agent), t.model, modeNames[t.mode]),
          action('Save template', () => {
            if (!p.name.trim() || !p.prompt.trim()) return
            patch({ templates: [...view.value.templates, { name:p.name.trim(), prompt:p.prompt, model:t.model, mode:t.mode, agent:t.agent }] })
            closePane()
          }),
        ]
        return [
          choose('Project',p,'project', mango.workspace.openProjects().map(x => [x,labels.value.get(x)])),
          !view.value.templates.length ? 'Use ⋯ → Save as template on a local card to save its model, permission mode and prompt.' : null,
          ...view.value.templates.map((entry,i) => h('div', { class:'mc-message' }, [
            h('b', {}, entry.name), h('div', {}, entry.prompt),
            line(agentLabel(entry.agent), entry.model, modeNames[entry.mode],
              action('Create draft', () => {
                if (!p.project) return
                const blank = localThreads().find(t=>t.projectPath === p.project && !t.archived && !t.worktree &&
                  !t.parentId && t.title === 'New chat' && !t.messages.length)
                if (blank && mango.chat.draft?.(blank.id)) {
                  p.error = 'There is already a draft in this project. Save or send it first.'
                  return
                }
                const chat = mango.chat.create({ projectPath:p.project, agent:entry.agent })
                store.setModel(chat.id, entry.model)
                store.setMode(chat.id, entry.mode)
                mango.chat.setDraft(chat.id, entry.prompt)
                closePane()
              }),
              action('Delete', () => patch({ templates:view.value.templates.filter((_,index) => index !== i) }))),
          ])),
        ]
      }
      const rulesView = p => {
        const triggers = { finished:'Successful run', error:'Failed run', waiting:'Needs you', settled:'Settled' }
        const byProject = projectPaths.value.map(x => [x,labels.value.get(x)])
        const archive = p.trigger === 'settled'
        const ops = archive ? { archive:'Archive after delay' } : { tag:'Add tag', pin:'Pin', notify:'Notify' }
        const op = ops[p.operation] ? p.operation : Object.keys(ops)[0]
        return [
          ...rules.value.map(r => line(
            action(r.enabled ? 'On' : 'Off', () => saveRules(rules.value.map(x => x.id === r.id ? {...x,enabled:!x.enabled} : x))),
            [triggers[r.trigger],r.project && projectName(r.project),r.contains,r.minutes && r.minutes + 'm',r.operation,r.tag].filter(Boolean).join(' · '),
            action('Delete', () => saveRules(rules.value.filter(x => x.id !== r.id))))),
          choose('When',p,'trigger',Object.entries(triggers)),
          choose('Project',p,'project',[['','All projects'],...byProject]),
          field('Chat title contains (optional)',p,'contains'),
          archive ? choose('Days since first observed settled',p,'days',options(['1','7','14','30'])) : null,
          p.trigger === 'waiting' ? choose('Wait in minutes',p,'delay',options(['0','5','15','30','60'])) : null,
          archive ? 'Archive matching settled chats after this delay.' : choose('Then',p,'operation',Object.entries(ops)),
          op === 'tag' ? tagPicker(p,true) : null,
          action(archive ? 'Add disabled archive rule' : 'Add rule', () => {
            if (op === 'tag' && !p.tag.trim()) { p.error = 'Enter a tag'; return }
            saveRules([...rules.value, { id: crypto.randomUUID(), enabled: !archive, trigger:p.trigger, project:p.project,
              contains:p.contains.trim(), operation:op, tag:op === 'tag' ? p.tag.trim() : '',
              minutes: archive ? Number(p.days)*1440 : p.trigger === 'waiting' ? Number(p.delay) : 0 }])
            p.error = ''
          }),
        ]
      }
      const showRuns = async t => {
        if (!t) return
        showPane('runs','Run history · ' + (t.title || 'Untitled chat'),{id:t.id, limit:25})
        const p = pane.value
        try { p.rows = t.remoteWindow ? await request(t,'runs') : await command(t,'runs') }
        catch (e) { p.error = String(e) }
      }
      const runView = p => {
        const t = editing(p.id)
        if (!t || !p.rows) return [p.error ? '' : 'Loading…']
        const rows = p.rows.flatMap(m => {
          const row = historyStats({messages:[{...m,role:'agent'}]})[period.value]
          return row ? [{m,row}] : []
        })
        return [
          h('small',{},periods[period.value]+' · Newest completed turns first · Current model '+t.model),
          ...rows.slice(0,p.limit).map(({m,row})=>{
            const cost = boardStats([t],()=>({all:row}),'all',rates.value)
            return h('div',{class:'mc-message'},[
              h('b',{},[m.createdAt ? new Date(m.createdAt).toLocaleString() : '',m.outcome].filter(Boolean).join(' · ')),
              [cost.tokens.toLocaleString()+' tokens',cost.costUsd!=null ? costText(cost.costUsd)+' reported' : '',
                cost.pricedByRate ? estimateText(cost.estimated, costText) + ' API est.' : '',m.files+' files',
                m.elapsedMs!=null ? duration(m.elapsedMs) : ''].filter(Boolean).join(' · '),
            ])
          }),
          !rows.length ? 'No completed turns in this period.' : null,
          rows.length>p.limit ? action('Show more',()=>{p.limit+=25}) : null,
        ]
      }
      const dialogs = { runs:runView, health: () => healthPanel(), preview: previewView, organize: organizeView, tasks: taskView, templates: templateView, rules: rulesView }
      const drawPane = () => {
        const p = pane.value
        return h('dialog', { class:'mc-review mc-pane' + (p.kind === 'organize' ? ' mc-organize' : ''), key:p.kind + p.id, 'aria-label':p.title,
          onVnodeMounted: v => v.el.showModal(), onCancel:closePane, onKeydown:e=>e.stopPropagation(),
          onClick:e => { if(e.target === e.currentTarget) closePane() },
        }, h('div', { class:'mc-review-inner' }, [
          line(h('strong',{ class:'mc-card-title' },p.title), action('Close',closePane)),
          ...dialogs[p.kind](p),
          p.error ? h('div',{ class:'mc-removed' },p.error) : null,
        ]))
      }
      const tagChips = t => {
        const { tags, priority } = organized.value[t.id]
        const ranked = priority && priority !== 'Normal'
        if (!tags.length && !ranked) return null
        const tag = tags[0]
        return h('div',{ class:'mc-tags' },[
          ranked ? h('strong',{ class:'mc-priority', 'data-rank':priority },priority) : null,
          tag ? h('button',{ type:'button', class:'mc-tag', title:tags.join(' · '), style:{color:tagColor(tag)},
            onClick:e=>{e.stopPropagation(); tagFilter.value = tagFilter.value === tag ? '' : tag},
          },tag) : null,
          tags.length > 1 ? h('button',{ type:'button', class:'mc-tag mc-more-tags', title:tags.slice(1).join(' · '),
            'aria-label':'Manage all tags', onClick:e=>{e.stopPropagation(); organize(t)},
          },'+' + (tags.length-1)) : null,
        ])
      }
      const cardMenu = (event, t, usage) => {
        event.preventDefault()
        event.stopPropagation()
        const anchor = { x:event.clientX, y:event.clientY }
        const remote = t.remoteWindow
        const direct = !remote || t.direct
        const editable = !remote && !t.parentId && !t.archived
        const isPinned = pinned.value.includes(t.id)
        const selected = picked.value.has(t.id)
        const option = settlement(t)
        const history = [
          direct && { label:'Run history', icon:'history', onSelect:()=>showRuns(t) },
          !t.archived && mango.commands?.list?.().some(c => c.id === 'flight-recorder.open') && {
            label:'Open in Flight Recorder', icon:'plane', onSelect:() => mango.commands.execute('flight-recorder.open', t.id),
          },
        ].filter(Boolean)
        const show = items => mango.ui.contextMenu(anchor, items.filter(Boolean))
        const group = (label, icon, items) => ({
          label, icon, onSelect:()=>show([{ label:'Back', icon:'arrow-left', onSelect:main }, ...items]),
        })
        const main = () => show([
          option,
          direct && { label:'Quick preview', icon:'eye', onSelect:()=>openPreview(t) },
          { label:'Organize…', icon:'tags', onSelect:()=>organize(t) },
          { label:isPinned?'Unpin':'Pin to top', icon:isPinned?'pin-off':'pin', onSelect:()=>togglePin(t.id) },
          !remote && { label:selected?'Deselect':'Select', icon:selected?'square-minus':'square-check', onSelect:()=>togglePick(t.id) },
          remote && direct && !t.parentId && boardStatus(t)!=='waiting' && {label:'Reply…',icon:'reply',onSelect:()=>quickReply(t)},
          editable && group('Agent settings…','settings',[
            { label:'Permission mode…', icon:'shield-check', onSelect:()=>permissions(anchor,[t]) },
            { label:'Model…', icon:'cpu', onSelect:()=>modelMenu(anchor,t) },
            { label:'Use as project defaults…', icon:'settings', onSelect:()=>preset(t) },
          ]),
          editable && group('Tasks & templates…','list-ordered',[
            { label:'Task queue…', icon:'list-ordered', disabled:!idle(t) || sequences.value.has(t.id),
              onSelect:()=>showPane('tasks','Task queue · '+t.title,{id:t.id,tasks:''}) },
            { label:'Save as template…', icon:'notebook', onSelect:()=>showPane('templates','Save template',{id:t.id,name:t.title,prompt:lastRequest(t)||''}) },
            { label:'Duplicate as branch', icon:'git-branch', disabled:!idle(t) || !t.messages.length,
              onSelect:()=>store.branchFrom(t.id,t.messages.at(-1).id) },
            { label:'Repeat last request…', icon:'repeat', disabled:!idle(t) || !lastRequest(t),
              onSelect:()=>quickReply(t,lastRequest(t)) },
          ]),
          remote && { label:'Open in other window', icon:'external-link', onSelect:()=>open(t.id) },
          remote && history.length > 0 && (history.length === 1 ? history[0] : group('History…','history',history)),
          !remote && group('More actions…','ellipsis',[
            { label:'Open chat', icon:'external-link', onSelect:()=>open(t.id) },
            ...history,
            { label:notes.value[t.id]?'Edit board note…':'Add board note…', icon:'sticky-note', onSelect:()=>editNote(t) },
            { label:'Copy summary', icon:'clipboard-copy', onSelect:()=>copySummary(t,usage) },
            { label:'Show project in Files', icon:'folder-open', onSelect:()=>mango.ui.files.reveal(t.projectPath).catch(failed) },
            { label:'Rename', icon:'pencil', onSelect:()=>rename(t) },
            boardStatus(t)==='finished' && { label:'Dismiss until next run', icon:'eye-off', onSelect:()=>dismissed.value.add(t.id) },
            editable && { label:'Archive', icon:'archive', disabled:!idle(t), onSelect:()=>store.archive(t.id) },
          ]),
          (remote ? direct && !t.parentId && inPlay(t) : ['running','queued'].includes(t.status)) &&
            { label:'Stop', icon:'square', divider:true, onSelect:()=>stop(t) },
        ])
        return main()
      }

      const overlaps = computed(() => sharedEdits(localThreads()))
      // Keep a snapshot while reviewing. A new run must not replace the text under the cursor.
      const review = ref(null)
      const inspect = thread => {
        const files = reportedChanges(thread)
        if (files.length) review.value = { title: thread.title, files, index: 0, limit: 250 }
      }
      const reviewDialog = () => {
        const current = review.value
        const file = current.files?.[current.index]
        const close = () => { review.value = null }
        const lines = file?.lines.slice(0, current.limit)
        return h('dialog', {
          class: 'mc-review', 'aria-label': current.shared ? 'Shared files' : 'Reported file changes',
          onVnodeMounted: vnode => vnode.el.showModal(),
          onCancel: close, onKeydown: e => e.stopPropagation(),
          onClick: e => { if (e.target === e.currentTarget) close() },
        }, [
          h('div', { class: 'mc-review-inner' }, [
            h('div', { class: 'mc-card-top' }, [
              h('strong', { class: 'mc-card-title' }, current.title || 'Untitled chat'),
              action('Close', close),
            ]),
            current.shared ? h('div', { class: 'mc-review-lines selectable' },
              current.shared.map(text => h('p', { style: { overflowWrap: 'anywhere' } }, text))) : [
              h('div', { class: 'mc-meta' }, 'Reported edits · Last reply · ' + (current.index + 1) + ' / ' + current.files.length),
              h('select', {
                'aria-label': 'Changed file', value: current.index,
                onChange: e => { current.index = Number(e.target.value); current.limit = 250 },
              }, current.files.map((entry, i) => h('option', { value: i }, entry.path))),
              h('div', { class: 'mc-review-lines selectable', key: current.index, tabindex: 0 }, [
                lines.length ? h('pre', {}, lines.map(line => h('span', { 'data-kind': line.kind },
                  (line.kind === 'del' ? '− ' : line.kind === 'add' ? '+ ' : '  ') + line.text + '\n'))) :
                  h('p', {}, 'The agent reported a file change without a line-by-line diff.'),
                file.lines.length > lines.length ? action('Show more lines', () => { current.limit += 250 }) : null,
              ]),
            ],
          ]),
        ])
      }

      const card = ({ thread, children, status }, col, ids) => {
        const id = thread.id
        const option = settlement(thread)
        if (thread.remoteWindow) return h('div', {
          class: 'mc-card', key: id, role: 'button', tabindex: 0, 'data-status': status,
          onContextmenu: e => cardMenu(e, thread),
          title: 'Show chat in its Mango window', onClick: e => {
            if (!e.ctrlKey && !e.metaKey) open(id)
          },
        }, [
          h('div', { class: 'mc-card-top' }, [
            status === 'finished' ? h('span', { class: 'mc-finished' }, '✓') : h('span', { class: 'mc-pip' }),
            h('div', { class: 'mc-card-title' }, thread.title || 'Untitled chat'),
            h('button', { type: 'button', class: 'mc-more', 'aria-label': 'Chat actions', onClick: e => cardMenu(e, thread) }, '⋯'),
            view.value.showClock ? h(Clock, { start: status === 'waiting' ? waitStart(thread) : thread.start, updated: thread.updatedAt, running: ['waiting','running'].includes(status) }) : null,
            settleButton(option),
          ]),
          h('div', { class: 'mc-details' }, [
            h('span', { class: 'mc-project',style:{color:view.value.styles[thread.projectPath]} }, [
              h(ProjectBadge, { path: thread.projectPath, size: 'sm' }),
              h('span', { class: 'mc-heading' }, labels.value.get(thread.projectPath)),
            ]),
            view.value.showMeta ? h('span', { class: 'mc-meta' }, [agentLabel(thread.agent), thread.model].filter(Boolean).join(' · ')) : null,
          ]),
          view.value.showTags ? tagChips(thread) : null,
          h('div', { class:'mc-foot' }, [
            h('span',{class:'mc-meta'},'↗ '+windowLabel(thread.remoteWindow)+' · '+statusLabel(status)),
            mango.settings.get('showUsage') && thread.stats?.all?.tokens ? h('span',{title:usageLine(thread.stats.all)},formatTokens(thread.stats.all.tokens)+' tokens') : null,
            pinned.value.includes(id) ? h(Icon,{icon:'pin'}) : null,
            thread.direct ? action(thread.approvalCount ? 'Approvals · '+thread.approvalCount : 'Preview',()=>openPreview(thread)) : null,
          ]),
        ])
        const drag = view.value.manual && !view.value.privacy
        const progress = view.value.plans && planProgress(thread)
        const live = thread.status === 'running' || thread.status === 'queued'
        const isPinned = pinned.value.includes(thread.id)
        const result = status === 'finished' && thread.messages?.findLast(m => !m.idle)?.parts
          ?.findLast(p => p.type === 'text' && p.text?.trim())?.text
        const doing = result ? clip(result, 320) : activityOf(thread)
        const working = children.filter(c => c.status === 'running').length
        const details = turnDetails(thread)
        const shared = view.value.sharedFiles && overlaps.value.get(id)
        const hue = mango.stores?.workspace?.projectPrefs?.[thread.projectPath]?.color ?? projectHue(thread.projectPath)
        const meta = [view.value.showMode && modeNames[thread.mode], agentLabel(thread.agent), thread.model, thread.branch].filter(Boolean).join(' · ')
        const approvals = status === 'waiting' ? identified(thread) : []
        const question = thread.status === 'waiting' && !approvals.length && canAnswer() ? pendingQuestion(thread) : null
        const reconnecting = Boolean(liveOf(thread.id)?.reconnecting)
        const usage = totalUsage(thread, children)
        const cardRate = thread.agent === 'codex' && rates.value[thread.model]
        const localUsage = usageFor(thread)
        const estimate = cardRate && localUsage.unpriced ? (localUsage.input * cardRate.input + localUsage.output * cardRate.output) / 1e6 : null
        const used = mango.settings.get('showUsage') ? [estimate != null ? estimateText(estimate) : '',usageLine(usage)].filter(Boolean).join(' · ') : ''
        const pct = mango.settings.get('showUsage') ? contextPct(thread) : null
        return h('div', {
          key: id, class: ['mc-card', picked.value.has(id) && 'mc-selected'],
          draggable: drag, title: view.value.previews && !view.value.privacy ? details.preview : undefined,
          onDragstart: e => { dragging.value = { id, key: col.key }; e.dataTransfer.setData('text/plain', 'Move card') },
          onDragend: () => { dragging.value = null },
          onDragover: e => { if (dragging.value?.key === col.key) e.preventDefault() },
          onDrop: e => {
            if (dragging.value?.key !== col.key) return
            e.preventDefault()
            patch({ order: { ...view.value.order, [col.key]: reorder(ids, dragging.value.id, id) } })
            dragging.value = null
          }, style: { '--mc-hue': hue }, role: 'button', tabindex: 0, 'data-status': status,
          'aria-label': `${thread.title || 'Untitled chat'}, ${labels.value.get(thread.projectPath)}, ${statusLabel(status)}`,
          onClick: e => e.ctrlKey || e.metaKey || picked.value.size ? togglePick(id) : open(id),
          onContextmenu: e => cardMenu(e, thread, usage),
        }, [
          h('div', { class: 'mc-card-top' }, [
            picked.value.size ? h('input', { type: 'checkbox', checked: picked.value.has(id), 'aria-label': 'Select chat',
              onClick: e => { e.stopPropagation(); togglePick(id) } }) : null,
            status === 'finished'
              ? h('span', { class: 'mc-finished', title: 'Finished' }, '✓')
              : h(ThreadDot, { threadId: thread.id }),
            h('div', { class: 'mc-card-title', title: thread.title }, thread.title || 'Untitled chat'),
            h('span', { class: ['mc-pin', isPinned && 'is-pinned'] },
              h(IconButton, { label: isPinned ? 'Unpin' : 'Pin', active: isPinned, size: 'sm',
                onClick: e => { e.stopPropagation(); togglePin(thread.id) },
              }, () => h(Icon, { icon: 'pin' }))),
            h('button', { type: 'button', class: 'mc-more', 'aria-label': 'Chat actions', onClick: e => cardMenu(e, thread, usage) }, '⋯'),
            view.value.showClock ? h(Clock, { start: status === 'waiting' ? waitStart(thread) : details.start, updated: thread.updatedAt, running: ['waiting','running'].includes(status) }) : null,
            live
              ? h('span', { class: 'mc-stop' }, h(IconButton, { label: 'Stop', size: 'sm', onClick: e => { e.stopPropagation(); stop(thread) } }, () => h(Icon, { icon: 'square' })))
              : settleButton(option),
          ]),
          h('div', { class: 'mc-details' }, [
            h('span', { class: 'mc-project', title: thread.projectPath, style: {color:view.value.styles[thread.projectPath]} }, [
              h(ProjectBadge, { path: thread.projectPath, size: 'sm' }),
              h('span', { class: 'mc-heading' }, labels.value.get(thread.projectPath)),
            ]),
            h('span', { class: 'mc-meta', title: meta }, [peers.value.size && windowName(selfId), view.value.showMeta && meta].filter(Boolean).join(' · ')),
          ]),
          shared ? h('button', {
            type: 'button', class: 'mc-note mc-quiet', title: shared.join('\n'),
            onClick: e => {
              e.stopPropagation()
              review.value = { title: 'Files touched by other active chats', shared }
            },
          }, '↔ ' + shared.length + (shared.length === 1 ? ' shared file' : ' shared files')) : null,
          notes.value[id] ? h('button', {
            type: 'button', class: 'mc-note', title: notes.value[id],
            onClick: e => { e.stopPropagation(); editNote(thread) },
          }, '✎  ' + notes.value[id]) : null,
          view.value.showTags ? tagChips(thread) : null,
          sequences.value.has(id) ? line('Queue · '+sequences.value.get(id).pending.length+' pending',
            action('Cancel remaining',()=>{sequences.value.get(id).cancelled=true})) : null,
          reconnecting ? h('div', { class: 'mc-recon' }, 'Connection lost. The run goes on; reconnecting…') : null,
          progress ? h('div', { class: 'mc-meta' }, progress + ' tasks') : null,
          doing && (view.value.liveAction || status !== 'running') && !approvals.length ? h('div', { class: 'mc-doing', title: view.value.previews ? details.preview || doing : undefined }, doing) : null,
          ...approvals.map(approval => h('div', {
            class: 'mc-approval selectable', key: JSON.stringify([approval.messageId, approval.id ?? approval.partIndex]),
            role: 'group', 'aria-label': approval.title || 'Approval requested', onClick: e => e.stopPropagation(),
          }, [
            line(approvalType(approval), h(Clock,{start:approval.time,running:true})),
            h('strong', { title: approval.title }, approval.title || 'Approval requested'),
            approval.command ? h('details', { key: approval.command }, [
              h('summary', { title: approval.command }, approval.command.replace(/\r?\n/g, ' ↵ ')),
              h('pre', null, approval.command),
            ]) : null,
            approval.reason ? h('div', { class: 'mc-approval-reason', title: approval.reason }, approval.reason) : null,
            h('div', { class: 'mc-actions' }, canDecide() && (approval.title || approval.command || approval.reason) ? [
              h(Button, { variant: 'primary', size: 'sm', onClick: () => decide(thread, approval, true) }, () => 'Allow'),
              h(Button, { variant: 'secondary', size: 'sm', onClick: () => decide(thread, approval, false) }, () => 'Deny'),
            ] : [action('Review in chat', () => open(thread.id))]),
          ])),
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
          view.value.diffs && details.files.length ? h('button', {
            type: 'button', class: 'mc-diff', title: 'Review reported changes\n' + details.files.join('\n'),
            onClick: e => { e.stopPropagation(); inspect(thread) },
          }, [
            details.files.length + (details.files.length === 1 ? ' file' : ' files') + ' ›',
            details.added ? h('span', { class: 'mc-finished' }, '+' + details.added) : null,
            details.removed ? h('span', { class: 'mc-removed' }, '−' + details.removed) : null,
          ]) : null,
          h('div', { class: 'mc-foot' }, [
            h('span', { class: 'mc-meta', title: [used, pct != null ? pct + '% ctx' : '', !live && details.elapsed != null ? duration(details.elapsed) : ''].filter(Boolean).join(' · ') }, used),
            pct >= 80 ? h('span', { class: 'mc-quiet' }, 'Context high') : null,
            status === 'error' && !thread.parentId && !thread.archived && lastRequest(thread) ? action('Retry', () => quickReply(thread, lastRequest(thread))) : null,
            h(IconButton,{ label:'Quick preview', size:'sm',
              onClick:e=>{e.stopPropagation();openPreview(thread)} },()=>h(Icon,{icon:'eye'})),
            status === 'finished' && mango.stores?.threads?.persist ? action('Mark read', () => markRead(thread)) : null,
            !thread.parentId && !thread.archived && status !== 'waiting' ? action(status === 'finished' ? 'Continue' : 'Reply', () => quickReply(thread)) : null,
          ]),
          pct != null
            ? h('div', { class: 'mc-ctx', 'data-high': String(pct >= 80), title: `Context ${pct}% full` }, h('i', { style: { width: `${pct}%` } }))
            : null,
        ])
      }

      /** Arrow keys move between cards, Enter opens one, `/` jumps to the filter. */
      const onKey = e => {
        const root = e.currentTarget
        if (e.isComposing || e.defaultPrevented) return
        const typing = e.target.matches('input,textarea,select') || e.target.isContentEditable
        if (!view.value.privacy && ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' ||
            e.key === '?' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey)) {
          e.preventDefault()
          e.stopPropagation()
          if (!e.repeat) togglePalette(e.target)
          return
        }
        if (e.key === 'Escape') {
          if (palette.value !== null) closePalette()
          else if (e.target.classList.contains('mc-search') && view.value.query) patch({ query: '' })
          else if (picked.value.size) picked.value.clear()
          else if (usageOpen.value) {
            usageOpen.value = false
            root.querySelector('.mc-sum')?.focus()
          } else if (displayOpen.value) {
            displayOpen.value = false
            root.querySelector('.mc-display')?.focus()
          } else if (view.value.dashboard) patch({ dashboard: false })
          else return
          e.preventDefault()
          e.stopPropagation()
          return
        }
        if (!view.value.dashboard && e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault()
          root.querySelector('.mc-top .mc-search')?.focus()
          return
        }
        if (e.target.matches('.mc-top .mc-search') && e.key === 'Enter') {
          root.querySelector('.mc-card')?.focus()
          return
        }
        const card = e.target
        if (!(card instanceof HTMLElement) || !card.classList.contains('mc-card')) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          if (e.repeat) return
          if (e.key === ' ' || e.ctrlKey || e.metaKey) card.dispatchEvent(new MouseEvent('click', { ctrlKey: true }))
          else card.click()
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

      const filteredFolds = ref([])
      const group = col => {
        const filtering = focus.value !== 'all' || Boolean(view.value.query)
        const folds = filtering ? filteredFolds.value : view.value.collapsed
        const collapsed = folds.includes(col.key)
        const order = new Map((view.value.manual && view.value.order[col.key] || []).map((id, i) => [id, i]))
        const cards = order.size ? [...col.cards].sort((a,b) => (order.get(a.thread.id) ?? Infinity) - (order.get(b.thread.id) ?? Infinity)) : col.cards
        const ids = cards.map(c => c.thread.id)
        const finished = cards.filter(c => (!c.thread.remoteWindow || c.thread.direct) && c.status === 'finished')
        return h('section', { class: ['mc-group', collapsed && 'mc-folded'], 'data-status': col.status ?? '', key: col.key }, [
          h('header', { class: 'mc-group-head' }, [
            h('button', {
              type: 'button', class: 'mc-fold', 'aria-expanded': String(!collapsed), 'aria-label': (collapsed ? 'Expand ' : 'Collapse ') + col.title,
              onClick: () => {
                const next = collapsed ? folds.filter(k => k !== col.key) : [...folds, col.key]
                if (filtering) filteredFolds.value = next
                else patch({ collapsed: next })
              },
            }, collapsed ? '▸' : '▾'),
            col.projectPath ? h(ProjectBadge, { path: col.projectPath, size: 'sm' }) : h('span', { class: 'mc-pip' }),
            h('span', { class: 'mc-heading', title: col.projectPath || col.title }, labels.value.get(col.projectPath) ?? col.title),
            h('span', { class: 'mc-count' }, String(col.cards.length)),
            finished.length ? action('Review',()=>startReview(finished.map(c=>c.thread))) : null,
            finished.length ? action('Mark all read', () => finished.forEach(c => markRead(c.thread))) : null,
            col.projectPath && mango.workspace.openProjects().includes(col.projectPath)
              ? h(IconButton, { label: 'New chat in this project', size: 'sm', onClick: () => newChat(col.projectPath) }, () => h(Icon, { icon: 'plus' }))
              : null,
            h('span', { class: 'mc-hide' }, h(IconButton, { label: `Hide ${col.title}`, size: 'sm', onClick: () => toggleGroup(col.key) }, () => h(Icon, { icon: 'eye-off' }))),
          ]),
          collapsed ? null : col.cards.length
            ? h('div', { class: 'mc-cards' }, cards.map(c => card(c, col, ids)))
            : h('div', { class: 'mc-empty' }, 'No chats yet.'),
        ])
      }

      const toggleGroup = key => {
        const hidden = view.value.hiddenGroups
        patch({ hiddenGroups: hidden.includes(key) ? hidden.filter(k => k !== key) : [...hidden, key] })
      }

      // Only remember filters. In particular a saved view must never change permission or alert settings.
      const savedViews = computed(() => view.value.savedViews ?? [])
      const saveView = async () => {
        const name = (await mango.ui.prompt({
          title: 'Save current view',
          body: 'Saves projects, search text, status, grouping, hidden groups, archive visibility and sorting on this device.',
          placeholder: 'View name',
        }))?.trim()
        if (!name) return
        const previous = savedViews.value.find(v => v.name.toLowerCase() === name.toLowerCase())
        if (previous && !await mango.ui.confirm({ title: 'Replace “' + previous.name + '”?' })) return
        const { query, groupBy, sort, showArchived, hiddenProjects, hiddenGroups } = view.value
        const projects = projectPaths.value.filter(path => !hiddenProjects.includes(path))
        const entry = {
          name, query, groupBy, sort, showArchived, focus: focus.value,
          tag: tagFilter.value, priority: priorityFilter.value, window: windowFilter.value, deep: view.value.deep,
          projects: projects.length === projectPaths.value.length ? null : projects,
          hiddenGroups: hiddenGroups.filter(key => key.startsWith(groupBy + ':')),
        }
        patch({ savedViews: [...savedViews.value.filter(v => v !== previous), entry] })
      }
      const loadView = entry => {
        const { projects, query, groupBy, sort, showArchived, hiddenGroups } = entry
        const hiddenProjects = projects ? projectPaths.value.filter(path => !projects.includes(path)) : []
        if (projects && hiddenProjects.length === projectPaths.value.length) {
          mango.ui.toast({ title: 'Open a project from this view first', kind: 'warning' })
          return
        }
        picked.value.clear()
        filteredFolds.value = []
        focus.value = entry.focus
        tagFilter.value = entry.tag || ''
        priorityFilter.value = entry.priority || ''
        windowFilter.value = entry.window || ''
        patch({
          query, groupBy, sort, showArchived, hiddenProjects, deep: !!entry.deep,
          hiddenGroups: [...view.value.hiddenGroups.filter(key => !key.startsWith(groupBy + ':')), ...hiddenGroups],
        })
      }
      const viewMenu = (event, remove = false) => {
        const items = savedViews.value.map(entry => ({
          label: remove ? 'Delete “' + entry.name + '”' : entry.name,
          onSelect: async () => {
            if (!remove) return loadView(entry)
            if (await mango.ui.confirm({ title: 'Delete saved view “' + entry.name + '”?' })) {
              patch({ savedViews: savedViews.value.filter(v => v !== entry) })
            }
          },
        }))
        if (!remove) items.push({ label: 'Save current view…', divider: items.length > 0, onSelect: saveView })
        return mango.ui.contextMenu(event.currentTarget, items)
      }

      const windowOptions = () => [...new Set([selfId, ...peers.value.keys(), ...Object.keys(mango.stores?.byId?.('windows')?.table ?? {})])]
      const windowLabel = id => windowName(id) + (id === selfId ? ' · Here' : stale.value.has(id) || !peers.value.has(id) ? ' · Offline' : '')
      const windowPicker = () => h('select', {
        class:'mc-filter', value:windowFilter.value, 'aria-label':'Mango window',
        onChange:e => { windowFilter.value = e.target.value },
      }, [h('option',{ value:'' },'All windows'), ...windowOptions().map(id => h('option',{ value:id },windowLabel(id)))])
      const nameWindow = async id => {
        const name = await mango.ui.prompt({ title:'Name this window · ' + id, value:windowNames.value[id] || '' })
        if (typeof name === 'string') saveNames({ ...windowNames.value, [id]:name.trim() })
      }
      const colorPicker = (name, value, save) => h('label', { class:'mc-line' }, [
        h('input', {type:'color',value, onChange:e => save(e.target.value)}),name,
      ])
      const stylePanel = () => [
        toggleStyle('OLED background','oled'), toggleStyle('Show timers','showClock'),
        toggleStyle('Agent and model','showMeta'), toggleStyle('Show tags','showTags'),
        range('Corner radius', 'radius', 0, 22), range('Card spacing', 'spacing', 4, 24),
        ...projectPaths.value.map(path => colorPicker(labels.value.get(path),view.value.styles[path] || '#7799cc',
          value => patch({ styles:{ ...view.value.styles,[path]:value } }))),
        ...availableTags.value.map(tag => colorPicker('#'+tag, tagColor(tag),
          value => patch({ tagColors:{ ...view.value.tagColors,[tag]:value } }))),
        action('Reset appearance', () => patch({ oled:false,showClock:true,showMeta:true,showTags:true,styles:{},tagColors:{},radius:10,spacing:10 })),
      ]
      const toggleStyle = (name,key) => h('label', {}, [name,h('input',{ type:'checkbox',checked:view.value[key],
        onChange:e => patch({ [key]:e.target.checked }) })])
      const saveProfile = async () => {
        const name = (await mango.ui.prompt({title:'Workspace profile',body:'Save layout, colors, grouping and project filters.'}))?.trim()
        if (!name) return
        const profiles = view.value.profiles ?? []
        if (profiles.some(x=>x.name===name) && !await mango.ui.confirm({title:'Replace '+name+'?'})) return
        const keys = ['compact','size','oled','radius','spacing','styles','tagColors','showTags','showClock','showMeta','projectsBar',
          'groupBy','hiddenProjects','hiddenGroups','collapsed','sort','highlights','liveAction','diffs','plans','sharedFiles','showUsage','showSummary']
        const settings = Object.fromEntries(keys.filter(k=>Object.hasOwn(view.value,k)).map(k=>[k,view.value[k]]))
        patch({profiles:[...profiles.filter(x=>x.name!==name),{name,settings}]})
      }
      const canRetry = t => t.status === 'error' && !t.remoteWindow && !t.parentId && !t.archived && lastRequest(t)
      const retryAll = async chats => {
        const items = chats.filter(canRetry)
          .map(t => ({id:t.id,title:t.title,updated:t.updatedAt,text:lastRequest(t)}))
        if (!items.length) return failed('No local failures with a text request in this view')
        if (!await mango.ui.confirm({title:'Resend last text requests · '+items.length,
          body:'Text only, without attachments.\n'+items.map(x=>mangoTitle(x.id)+' · '+clip(x.text,120)).join('\n')})) return
        for (const x of items) {
          const t = mango.chat.get(x.id)
          if (t?.status === 'error' && !t.archived && t.updatedAt === x.updated && lastRequest(t) === x.text) {
            void Promise.resolve(mango.chat.send(x.id,x.text)).catch(failed)
          }
        }
      }
      const startReview = list => {
        const ids = list.filter(t=>boardStatus(t)==='finished' && (!t.remoteWindow || t.direct)).map(t=>t.id)
        if (ids.length) openPreview(editing(ids[0]),ids)
      }
      const boardActions = list => [
        ...(list.some(t=>boardStatus(t)==='finished' && (!t.remoteWindow || t.direct))
          ? [['Review finished', () => startReview(list)]] : []),
        ...(list.some(canRetry)
          ? [['Retry all failed…', () => retryAll(list)]] : []),
        ['Templates', () => showPane('templates','Agent templates',{project:mango.workspace.activeProject()})],
        ['Automations', () => showPane('rules','Automation rules',
          { trigger:'finished', project:'', contains:'', operation:'tag', tag:'Review', delay:'5', days:'7' })],
        ['Health & windows', () => showPane('health','Health & windows')],
        ['Save workspace profile…', saveProfile],
        ...(view.value.profiles || []).map(x=>['Profile · ' + x.name, () => patch(x.settings)]),
      ]
      const healthPanel = () => [
        ...windowOptions().map(id=>line(windowLabel(id), threads().filter(t=>(t.remoteWindow || selfId)===id).length+' chats',
          action('Rename',()=>{ closePane(); void nameWindow(id) }))),
        ...threads().filter(t=>t.status==='running' && (liveOf(t.id)?.reconnecting || clock.value-t.updatedAt>300000)).map(t=>
          line(t.title,liveOf(t.id)?.reconnecting?'Reconnecting':'Quiet · '+ago(t.updatedAt,clock.value),action('Open',()=>{closePane();open(t.id)}))),
        ...threads().filter(asleep).map(t=>line('Snoozed',t.title,action('Restore',()=>editMeta(t.id,{until:0})))),
        ...[...sequences.value].map(([id,job])=>line(mangoTitle(id),job.pending.length+' pending',action('Cancel remaining',()=>{job.cancelled=true}))),
        ...(view.value.profiles || []).map(x=>line('Profile · '+x.name,action('Delete',()=>patch({ profiles:view.value.profiles.filter(y=>y!==x) })))),
      ]
      const awayStrip = chats => {
        const since = awaySince.value
        if (!since || !view.value.away) return null
        const changed = chats.filter(t=>!t.archived && t.updatedAt >= since)
        const finished = changed.filter(t=>boardStatus(t)==='finished')
        const needs = changed.filter(t=>boardStatus(t)==='waiting')
        const errors = changed.filter(t=>t.status==='error')
        const files = changed.reduce((n,t)=>n+(t.remoteWindow?t.lastFiles || 0:turnDetails(t).files.length),0)
        if (!finished.length && !needs.length && !errors.length && !files) return null
        return h('div',{class:'mc-chips mc-away'},[
          h('strong',{},'While you were away'), finished.length+' unread · '+needs.length+' need you · '+errors.length+' failed · '+files+' file edits',
          finished.length ? action('Review',()=>{awaySince.value=null;startReview(finished)}) : null,
          action('Dismiss',()=>{awaySince.value=null}),
        ])
      }

      const displayOpen = ref(false)
      const displayPanel = () => {
        const eligible = localThreads().filter(editableMode)
        const edits = eligible.filter(t => t.mode === 'edits').length
        const muted = !view.value.notifications
        const toggle = (label, key, disabled = false) => {
          const local = Object.hasOwn(view.value, key)
          return h('label', { key }, [label, h('input', {
            type: 'checkbox', disabled,
            checked: Boolean(local ? view.value[key] : mango.settings.get(key)),
            onChange: e => {
              const enabled = e.target.checked
              if (local) patch({ [key]: enabled })
              else mango.settings.set(key, enabled)
              if (key === 'sound' && enabled) chime('finished')
            },
          })])
        }
        const section = (title, items) => settingsTab.value === title ? h('section', { key: title }, items) : null
        return h('div', { class: 'mc-options', role: 'region', 'aria-label': 'Display settings' }, [
          seg(['Cards', 'Board', 'Appearance', 'Permissions', 'Notifications'].map(x => [x,x]), settingsTab.value, value => { settingsTab.value = value }),
          section('Appearance', stylePanel()),
          section('Cards', [
            seg(['Small','Medium','Large'].map(x => [x,x]), view.value.size, size => patch({ size })),
            toggle('Auto-detect tags', 'autoTags'),
            toggle('Live action', 'liveAction'),
            toggle('Task progress', 'plans'),
            toggle('File changes', 'diffs'),
            toggle('Shared file hints', 'sharedFiles'),
            toggle('Hover previews', 'previews'),
            toggle('Quiet after 5 minutes', 'quiet'),
            toggle('Compact cards', 'compact'),
            toggle('Status flashes and colored borders', 'highlights'),
            toggle('Tokens and cost', 'showUsage'),
          ]),
          section('Board', [
            action('Save current view…', saveView),
            savedViews.value.length ? action('Delete saved view…', e => viewMenu(e, true)) : null,
            toggle('While you were away', 'away'),
            toggle('Search messages and filenames across windows', 'deep'),
            toggle('Project bar', 'projectsBar'),
            toggle('Drag to reorder within groups', 'manual'),
            action('Reset card order', () => patch({ manual: false, order: {} })),
            toggle('Privacy · status only', 'privacy'),
            toggle('Summary line', 'showSummary'),
            toggle('Archived chats', 'showArchived'),
            toggle('Separate sub-agent cards', 'showSubagents'),
            toggle('Open chats on another display', 'openOnOtherDisplay'),
          ]),
          section('Permissions', [
            h('label', {}, [
              'Auto-accept edits (' + edits + '/' + eligible.length + ')',
              h('input', {
                type: 'checkbox', disabled: !modesAvailable || !eligible.length,
                checked: edits > 0 && edits === eligible.length,
                indeterminate: edits > 0 && edits < eligible.length,
                onChange: e => applyEditMode(mango.stores.threads, eligible, e.target.checked),
              }),
            ]),
            h('small', {}, 'All open projects, including hidden chats. Off sets Ask. Excludes archived chats, sub-agents, Plan and Full auto. Takes effect next run.'),
            toggle('Auto-accept edits in new chats', 'editsForNew', !modesAvailable || !mango.chat.onThreadCreated),
            toggle('Show permission mode on cards', 'showMode'),
          ]),
          section('Notifications', [
            toggle('Enable notifications', 'notifications'),
            toggle('Needs you', 'notifyWaiting', muted),
            toggle('Failed', 'notifyError', muted),
            toggle('Reminder tone after 5 minutes', 'reminder', muted),
            toggle('Smart alerts · requests and failures only', 'smart', muted),
            toggle('Finished', 'notifyFinished', muted || view.value.smart),
            toggle('System notifications', 'systemNotify', muted),
            toggle('Sound on finish or failure', 'sound', muted),
          ]),
        ])
      }

      const seg = (options, current, onPick) =>
        h('div', { class: 'mc-seg', role: 'group' }, options.map(([value, label]) =>
          h('button', { type: 'button', 'aria-pressed': String(current === value), onClick: () => onPick(value) }, label)))

      return () => {
        const all = threads()
        const projects = projectPaths.value
        const empty = !all.length
        const archivedOnly = !view.value.showArchived && all.every(t => t.archived)
        const { shown, counts } = dashboard.value
        const clearFilters = () => {
          windowFilter.value = tagFilter.value = priorityFilter.value = ''
          focus.value = 'all'
          patch({ query: '', hiddenProjects: [] })
        }
        const reset = () => {
          windowFilter.value = tagFilter.value = priorityFilter.value = ''
          focus.value = 'all'
          dismissed.value.clear()
          const prefix = view.value.groupBy + ':'
          patch({ query: '', hiddenProjects: [], hiddenGroups: view.value.hiddenGroups.filter(k => !k.startsWith(prefix)) })
        }
        const hidden = columns.value.filter(c => c.hidden)
        const dismissedCount = all.filter(t => dismissed.value.has(t.id)).length
        const selected = projects.filter(path => !view.value.hiddenProjects.includes(path))
        const countedProjects = windowFilter.value
          ? new Set(scopedChats.value.filter(t=>!t.archived).map(t=>t.projectPath)).size
          : selected.length
        const projectFilter = selected.length !== projects.length
        const hasFilters = windowFilter.value || tagFilter.value || priorityFilter.value || projectFilter || focus.value !== 'all' || view.value.query
        const projectMenu = e => mango.ui.contextMenu(e.currentTarget, [
          { label: 'All projects', checked: !projectFilter, onSelect: () => patch({ hiddenProjects: [] }) },
          ...projects.map(path => ({
            label: labels.value.get(path), checked: projectFilter && selected.length === 1 && selected.includes(path),
            onSelect: () => selectProject(path),
          })),
        ])
        const activeCards = shown.flatMap(c => c.cards).map(c => c.thread)
        const chosen = activeCards.filter(t => !t.remoteWindow && picked.value.has(t.id))
        const hiddenPicks = picked.value.size - chosen.length
        if (view.value.privacy) return h('div', { class: 'mc' }, [
          h('div', { class: 'mc-top' }, [
            h('div', { class: 'mc-title' }, 'Mission Control · Privacy'),
            action('Show chats', () => patch({ privacy: false })),
          ]),
          h('div', { class: 'mc-chips' }, counts.map(([,label,n]) => h('span', { class: 'mc-meter' }, label + ' · ' + n))),
          h('div', { class: 'mc-board' }, STATUS_GROUPS.map(({ key, title }) => {
            const matches = activeCards.filter(t => boardStatus(t) === key)
            return matches.length ? h('section', { class: 'mc-group' }, [
              h('div', { class: 'mc-group-head' }, title),
              h('div', { class: 'mc-cards' }, matches.map(t => h('div', { class: 'mc-card', 'data-status': key }, [
                agentLabel(t.agent), h(Clock, { start: runStart(t), updated: t.updatedAt, running: key === 'running' }),
              ]))),
            ]) : null
          })),
        ])
        const usage = view.value.showSummary && mango.settings.get('showUsage') ? totals.value : null

        return h('div', { tabindex: -1, style:{'--mc-radius':view.value.radius+'px','--mc-spacing':view.value.spacing+'px'}, class: ['mc', view.value.oled && 'mc-oled', view.value.highlights && 'mc-highlights', view.value.compact && 'mc-compact', view.value.dashboard && 'mc-dashboard'], onKeydown: onKey }, [
          h('div', { class: 'mc-top' }, [
            h('div', { class: 'mc-title' }, 'Mission Control'),
            view.value.showSummary
              ? h(usage ? 'button' : 'div', usage ? {
                  type: 'button', class: 'mc-sum',
                  'aria-expanded': String(usageOpen.value),
                  title: [
                    countedProjects + (countedProjects === 1 ? ' project' : ' projects'),
                    usage.costUsd != null && costText(usage.costUsd) + ' reported',
                    usage.pricedByRate && estimateText(usage.estimated, costText) + ' API estimate',
                    usage.unpriced > usage.pricedByRate && (usage.unpriced - usage.pricedByRate).toLocaleString() + ' unpriced',
                    usage.tokens.toLocaleString() + ' tokens',
                  ].filter(Boolean).join(' · '),
                  onClick: () => {
                    palette.value = null
                    displayOpen.value = false
                    usageOpen.value = !usageOpen.value
                  },
                } : {
                  class: 'mc-sum',
                }, [
                  !usage || (!usage.tokens && usage.costUsd == null) ? countedProjects + (countedProjects === 1 ? ' project' : ' projects') : '',
                  period.value !== 'all' && usage ? periods[period.value] : '',
                  formatCost(usage?.costUsd),
                  usage?.pricedByRate ? estimateText(usage.estimated) : '',
                  usage?.tokens ? formatTokens(usage.tokens) + ' tokens' : '',
                ].filter(Boolean).join(' · '))
              : null,
            h('div', { class: 'mc-spacer' }),
            action(view.value.dashboard ? 'Exit dashboard' : 'Dashboard', () => patch({ dashboard: !view.value.dashboard })),
            h('button', { type: 'button', class: 'mc-text-btn mc-display',
              'aria-expanded': String(displayOpen.value),
              onClick: () => {
                palette.value = null
                usageOpen.value = false
                displayOpen.value = !displayOpen.value
              },
            }, displayOpen.value ? 'Display ▴' : 'Display ▾'),
            h('button', { type: 'button', class: 'mc-text-btn', onClick: e => viewMenu(e) }, 'Views ▾'),
            h('button', {
              type: 'button', class: 'mc-text-btn',
              onClick: e => void mango.ui.contextMenu(e.currentTarget, SORTS.map(([value, label]) => ({
                label, checked: view.value.sort === value, onSelect: () => patch({ sort: value }),
              }))),
            }, 'Sort ▾'),
            seg([['status', 'Status'], ['project', 'Project'], ['agent', 'Agent']], view.value.groupBy, v => patch({ groupBy: v })),
            h('input', {
              class: 'mc-search', type: 'search', placeholder: 'Filter  /', 'aria-label': 'Filter chats', value: view.value.query,
              onInput: e => { view.value = { ...view.value, query: e.target.value } },
            }),
            h(Button, { variant: 'primary', size: 'sm', onClick: () => newChat() }, () => [h(Icon, { icon: 'plus' }), 'New chat']),
          ]),
          pane.value ? drawPane() : null,
          awayStrip(scopedChats.value),
          undo.value && undo.value.until > clock.value && editing(undo.value.id)?.status === 'done'
            ? h('div',{class:'mc-chips'},['Settled · '+mangoTitle(undo.value.id),action('Undo',()=>{
              settlement(editing(undo.value.id))?.onSelect()
              undo.value = null
            })]) : null,
          usage && usageOpen.value ? usagePanel(usage) : null,
          review.value ? reviewDialog() : null,
          palette.value !== null ? paletteView(activeCards) : null,
          hiddenPicks ? h('small', { class: 'mc-chips' }, hiddenPicks + ' hidden selections excluded') : null,
          picked.value.size ? bulkBar(chosen) : null,
          displayOpen.value && !view.value.dashboard ? displayPanel() : null,
          view.value.projectsBar ? h('div', { class: 'mc-chips mc-projectbar' }, [
            action('All projects', () => selectProject(null)),
            ...projects.map(path => {
              const chats = all.filter(t => inWindow(t) && t.projectPath === path && !t.archived)
              const totals = tally(chats)
              const finished = chats.filter(t => boardStatus(t) === 'finished').length
              const summary = [
                totals.running && totals.running + ' running',
                totals.waiting && totals.waiting + ' waiting',
                totals.error && totals.error + ' failed',
                totals.queued && totals.queued + ' queued',
                finished && finished + ' finished',
              ].filter(Boolean).join(' · ')
              return h('button', { class: 'mc-chip', type: 'button', key: path,
                'aria-pressed': String(projectFilter && selected.includes(path)), onClick: () => selectProject(path),
              }, [h(ProjectBadge, { path, size: 'sm' }), labels.value.get(path),
                summary || 'Quiet'])
            }),
          ]) : null,
          h('div', { class: 'mc-chips mc-toolbar' }, [
            (peers.value.size || windowFilter.value || windowOptions().length>1) ? windowPicker() : null,
            stale.value.size ? action('Connection lost',()=>showPane('health','Health & windows')) : null,
            (availableTags.value.length || tagFilter.value) ? h('select',{class:'mc-filter',value:tagFilter.value,'aria-label':'Tag',onChange:e=>{tagFilter.value=e.target.value}},
              [h('option',{value:''},'All tags'),...chatTags(availableTags.value,tagFilter.value).map(x=>h('option',{value:x},x))]) : null,
            (Object.values(meta.value).some(m=>m.priority && m.priority !== 'Normal') || priorityFilter.value) ? h('select',{class:'mc-filter',value:priorityFilter.value,'aria-label':'Priority',onChange:e=>{priorityFilter.value=e.target.value}},
              [h('option',{value:''},'All priorities'),...priorities.map(x=>h('option',{value:x},x))]) : null,
            !view.value.projectsBar && (projects.length > 1 || projectFilter)
              ? h('button', { type: 'button', class: 'mc-chip', 'aria-pressed': String(projectFilter), onClick: projectMenu }, [
                  projectFilter && selected.length === 1 ? h(ProjectBadge, { path: selected[0], size: 'sm' }) : null,
                  h('span', { class: 'mc-heading' }, !projectFilter ? 'All projects' : selected.length === 1 ? labels.value.get(selected[0]) : `${selected.length} projects`),
                  h('span', { class:'mc-chevron', 'aria-hidden':'true' }),
                ])
              : null,
            ...counts.map(([key, label, count]) => h('button', {
              key, type: 'button', class: 'mc-meter', 'data-status': key,
              'aria-pressed': String(focus.value === key),
              title: key === 'focus' ? 'Active chats, failures and unread results' : label,
              onClick: () => {
                filteredFolds.value = []
                focus.value = focus.value === key ? 'all' : key
              },
            }, [label, h('b', {}, String(count))])),
            hasFilters ? h('button', { type: 'button', class: 'mc-text-btn', onClick: clearFilters }, 'Clear filters') : null,
          ]),
          hidden.length || dismissedCount ? h('div', { class: 'mc-chips mc-restore' }, [
            dismissedCount ? action('Restore dismissed · ' + dismissedCount, () => dismissed.value.clear()) : null,
            hidden.length ? 'Hidden' : null,
            ...hidden.map(col => h('button', {
              type: 'button', class: 'mc-chip', key: col.key, onClick: () => toggleGroup(col.key),
              'aria-label': `Show ${col.title}`,
            }, [h(Icon, { icon: 'plus' }), h('span', { class: 'mc-heading' }, labels.value.get(col.projectPath) ?? col.title)])),
          ]) : null,
          h('div', { class: 'mc-layout' }, [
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
                : h('div', { class: 'mc-board', 'data-size': view.value.size }, shown.map(group)),
          ]),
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

  const noticesSent = new Map()
  const tell = (threadId, status) => {
    const thread = mango.chat.get(threadId)
    if (!thread) return
    // The chat in front of the person already says it.
    if (mango.chat.active()?.id === threadId && document.hasFocus()) return
    const notification = threadId + ':' + status
    if (Date.now() - (noticesSent.get(notification) || 0) < 3000) return
    noticesSent.set(notification, Date.now())
    const paths = new Set([thread.projectPath, ...mango.workspace.openProjects(), ...threads().map(t => t.projectPath)])
    const project = projectLabels([...paths]).get(thread.projectPath)
    const notice = statusToast(thread, status, id => mango.chat.show(id), project)
    mango.ui.toast(notice)
    if (mango.settings.get('systemNotify') && !document.hasFocus()) {
      mango.ui.notify(notice.title, notice.body)
    }
  }

  mango.chat.onStatusChange((threadId, status) => {
    if (status === 'running' && !starts.has(threadId)) {
      lastStart = Math.max(Date.now(), lastStart + 1)
      starts.set(threadId, lastStart)
    }
    if (status !== 'running' && status !== 'waiting') starts.delete(threadId)
    const current = mango.chat.get(threadId)
    if (status === 'waiting' && current) identified(current)
    if (status !== 'done' && settledAt[threadId]) {
      delete settledAt[threadId]
      mango.storage.set(settledKey, settledAt)
    }
    if (status === 'waiting' && !waiting.has(threadId)) waiting.set(threadId, Date.now())
    if (status !== 'waiting') {
      waiting.delete(threadId)
      reminderSent.delete(threadId)
    }
    if (status === 'running' && meta.value[threadId]?.until) editMeta(threadId, { until: 0 })
    if (status === 'error') runRules(current, 'error')
    dismissed.value.delete(threadId)
    if (!view.value.notifications || view.value.privacy) return
    if (status === 'error' && view.value.sound) chime(status)
    if (status === 'waiting' && mango.settings.get('notifyWaiting')) {
      tell(threadId, 'waiting')
    } else if (status === 'error' && mango.settings.get('notifyError')) {
      tell(threadId, 'error')
    }
  })
  mango.chat.onTurnEnd((threadId, ok) => {
    currentUsage.value.delete(threadId)
    const thread = mango.chat.get(threadId)
    const last = thread?.messages?.at(-1)
    if (!ok || !last || last.idle || last.role !== 'agent' || last.outcome !== 'done') return
    runRules(thread, 'finished')
    if (!view.value.notifications || view.value.privacy || view.value.smart) return
    if (view.value.sound) chime('finished')
    if (mango.settings.get('notifyFinished')) tell(threadId, 'finished')
  })

  mango.onDispose(() => { void audio?.close() })

}
