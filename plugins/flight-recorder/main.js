/**
 * Flight Recorder reconstructs turns from Mango's open chat histories. Only preferences, the time
 * mark and user-created review data are stored. The exported helpers work without Vue or a running Mango instance.
 */

/** Only text parts belong in a request or answer. Leave thinking, notices and tool output in the chat. */
function messageText(parts) {
  return parts.filter(p => p?.type === 'text' && typeof p.text === 'string').map(p => p.text).join('\n\n').trim()
}

const rasterMime = /^image\/(?:png|jpeg|gif|webp|avif|bmp)$/i
const rasterFile = /\.(png|jpe?g|gif|webp|avif|bmp)$/i

/** Keep references only. The expanded comment loads the original from Mango. */
export function chatPictures(...groups) {
  const pictures = new Map()
  for (const group of groups) {
    if (!Array.isArray(group)) continue
    for (const item of group) {
      if (!item || typeof item !== 'object') continue
      const path = turnString(item.path)
      const name = turnString(item.name) || path.split(/[\\/]/).pop() || 'Image'
      const ext = name.match(rasterFile)?.[1].toLowerCase()
      const mime = rasterMime.test(turnString(item.mime)) ? item.mime.toLowerCase()
        : ext ? 'image/' + (ext === 'jpg' ? 'jpeg' : ext) : ''
      const thumb = /^data:image\/(?:png|jpeg|gif|webp|avif|bmp);base64,/i.test(turnString(item.thumb)) ? item.thumb : ''
      if ((!mime && !thumb) || (!path && !thumb)) continue
      const key = path || item.id || name
      if (!pictures.has(key)) pictures.set(key, { name, path, mime, thumb })
    }
  }
  return [...pictures.values()]
}

/** Markdown images are handled by Mango. Also recognize standalone local image names and file links. */
export function linkedPictures(text, attachments = [], markdownOnly = false) {
  const paths = new Set()
  let fence = ''
  for (const line of text.split('\n')) {
    const marker = line.trimStart().match(/^`{3,}|^~{3,}/)?.[0]
    if (marker) {
      if (!fence) fence = marker
      else if (marker.startsWith(fence)) fence = ''
      continue
    }
    if (fence || /^(?:    |\t)/.test(line)) continue
    if (markdownOnly) {
      for (const match of line.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) {
        const [picture] = linkedPictures('[image](' + match[1] + ')', attachments)
        if (picture) paths.add(picture.path)
      }
      continue
    }
    const raw = line.trim()
    const link = raw.match(/^\[[^\]]*\]\((.+)\)$/)
    const path = (link?.[1] || raw.replace(/^`([^`]+)`$/, '$1')).replace(/^<(.+)>$/, '$1')
    if (!rasterFile.test(path) || /[<>|*?"\r\n]/.test(path)) continue
    const local = path.replace(/^[a-z]:[\\/]/i, '')
    if (/[:]|^[\\/]{2}/.test(local)) continue
    if (!link && !raw.startsWith('`') && !path.includes('/') && path.split(/\s+/).length > 5) continue
    if (!attachments.some(a => a.path === path || a.name === path)) paths.add(path)
  }
  return [...paths].map(path => ({ name: path.split(/[\\/]/).pop(), path, linked: true }))
}

function turnStatus(message, currentStatus) {
  if (['done', 'error', 'stopped'].includes(message.outcome)) return message.outcome
  return ['waiting', 'running', 'error'].includes(currentStatus) ? currentStatus : 'unknown'
}

// Most adapters already give relative paths. Keep paths outside the working directory absolute.
function editPath(target, root) {
  const path = target.replaceAll('\\', '/')
  const prefix = root.replaceAll('\\', '/').replace(/\/+$/, '') + '/'
  return root && path.startsWith(prefix) ? path.slice(prefix.length) : path.replace(/^\.\//, '')
}

const turnString = value => typeof value === 'string' ? value : ''

/** Each agent message is a turn. Chat metadata describes the thread as it is now. */
export function collectTurns(threads) {
  const result = []
  const byId = new Map()
  for (const thread of Array.isArray(threads) ? threads : []) {
    if (thread?.id && Array.isArray(thread.messages)) byId.set(thread.id, thread)
  }
  for (const thread of byId.values()) {
    for (const turn of threadTurns(thread, byId)) result.push(turn)
  }
  return result.sort((a, b) => b.time - a.time)
}

function threadTurns(thread, byId) {
  const result = []
  if (thread.archived || !Array.isArray(thread.messages)) return result
  const { messages } = thread
  const projectPath = turnString(thread.projectPath)
  // Sub-agents run in the worktree of their top-level chat.
  let root = thread
  const seen = new Set()
  while (root.parentId && byId?.has(root.parentId) && !seen.has(root.id)) {
    seen.add(root.id)
    root = byId.get(root.parentId)
  }
  const worktree = turnString(thread.worktree || root.worktree)
  const ids = new Set()
  let request = ''
  let attachments = []
  let askedAt = null
  let promptCount = 0
  let timedPrompts = 0
  let totalMs = 0
  let promptNumber = null
  for (const [index, message] of messages.entries()) {
    const parts = Array.isArray(message?.parts) ? message.parts : []
    if (message?.role === 'user') {
      promptNumber = ++promptCount
      request = messageText(parts)
      attachments = chatPictures(message.attachments)
      askedAt = message.createdAt
      continue
    }
    if (message?.role !== 'agent') continue
    const events = []
    const childIds = []
    const tools = []
    const files = new Set()
    const patches = new Map()
    for (const part of parts) {
      if (part?.type === 'text' && turnString(part.text).trim()) events.push({ kind: 'text', text: part.text })
      if (part?.type === 'notice') events.push({ kind: 'notice', text: turnString(part.text), level: part.level })
      if (part?.type === 'approval') events.push({ kind: 'approval', state: part.state })
      if (part?.type !== 'tool') continue
      if (turnString(part.childId)) childIds.push(part.childId)
      const event = { kind: 'tool', index: tools.length }
      events.push(event)
      const tool = turnString(part.tool) || 'other'
      const target = turnString(part.target)
      const status = turnString(part.status) || 'unknown'
      tools.push({ tool, target, status, summary: turnString(part.summary) })
      if (status === 'ok' && (tool === 'edit' || tool === 'write')) {
        const path = editPath(target, worktree || projectPath)
        if (!path.trim()) continue
        files.add(path)
        if (Array.isArray(part.diff) && part.diff.length) {
          if (!patches.has(path)) patches.set(path, [])
          event.path = path
          event.patch = patches.get(path).length
          patches.get(path).push(part.diff)
        }
      }
    }
    const key = turnString(message.id) && !ids.has(message.id) ? message.id : index
    ids.add(key)
    const time = Number.isFinite(message.createdAt) && Math.abs(message.createdAt) <= 8.64e15 ? message.createdAt : 0
    const elapsedMs = Number.isFinite(message.elapsedMs) && message.elapsedMs >= 0 ? message.elapsedMs : null
    if (!message.idle && promptNumber != null && elapsedMs != null) {
      totalMs += elapsedMs
      timedPrompts++
    }
    // Mango measures elapsedMs from the request, even if the answer starts later.
    const started = !message.idle && Number.isFinite(askedAt) ? askedAt : time
    const errors = parts.filter(p => p?.type === 'notice' && p.level === 'error').map(p => turnString(p.text))
    const answer = messageText(parts)
    const images = chatPictures(message.attachments, ...parts.filter(p => p?.type === 'tool').map(p => p.images))
    result.push({
      id: JSON.stringify([thread.id, key]),
      threadId: thread.id,
      parentId: thread.parentId || null,
      title: turnString(thread.title) || 'Untitled chat',
      projectPath, worktree,
      branch: turnString(thread.branch || root.branch),
      agent: turnString(thread.agent) || 'unknown',
      model: turnString(thread.model),
      time, started, usage: message.usage, elapsedMs, finishedAt: elapsedMs == null ? null : started + elapsedMs,
      status: turnStatus(message, index === messages.length - 1 ? thread.status : null),
      promptNumber: message.idle ? null : promptNumber,
      request: message.idle ? '' : request,
      answer,
      requestPictures: message.idle ? [] : [...attachments, ...linkedPictures(request, attachments)],
      answerPictures: [...images, ...linkedPictures(answer, [...attachments, ...images])],
      files: [...files], tools, patches, errors, events, childIds,
    })
    request = ''
    attachments = []
    askedAt = null
    promptNumber = null
  }
  // Compute once per chat, before search, time and status filters hide individual turns.
  const timing = { totalMs: timedPrompts ? totalMs : null, timedPrompts }
  const activeStart = result.at(-1)?.promptNumber ? liveStart(result.at(-1)) : null
  for (const turn of result) {
    turn.activeStart = activeStart
    turn.promptCount = promptCount
    turn.timing = timing
  }
  return result
}

/** A search can match different words in different fields of the same turn. */
export function filterTurns(turns, { query, projectPath, agent, status, after, editsOnly, file, sinceMark } = {}) {
  const words = turnString(query).toLowerCase().split(/\s+/).filter(Boolean)
  return turns.filter(turn => {
    if (projectPath && turn.projectPath !== projectPath) return false
    if (agent && turn.agent !== agent) return false
    if (status && turn.status !== status) return false
    if (after && turn.time < after) return false
    if (sinceMark && turn.time < sinceMark && (turn.finishedAt ?? 0) < sinceMark
      && turn.status !== 'running' && turn.status !== 'waiting') return false
    if (file && !turn.files.includes(file)) return false
    if (editsOnly && !turn.files.length) return false
    if (!words.length) return true
    const fields = [turn.title, turn.projectPath, turn.worktree, turn.branch, turn.agent, turn.model,
      turn.status, turn.request, turn.answer, ...turn.files]
    for (const image of [...(turn.requestPictures ?? []), ...(turn.answerPictures ?? [])]) fields.push(image.name)
    for (const tool of turn.tools) fields.push(tool.tool, tool.target, tool.summary)
    const text = fields.join('\n').toLowerCase()
    return words.every(word => text.includes(word))
  })
}


/** Only inspect diff lines when the file is expanded. Adapters may already have capped them. */
export function recordedDiff(patches, limit = 200, locale = 'en') {
  const lines = []
  for (const patch of patches ?? []) {
    if (!Array.isArray(patch)) continue
    for (const line of patch) {
      if (!['add', 'del', 'ctx', 'hunk'].includes(line?.kind) || typeof line.text !== 'string') continue
      if (lines.length >= limit) return [...lines, { kind: 'hunk', text: locale === 'de' ? 'Vorschau auf ' + limit + ' Zeilen begrenzt' : 'Preview limited to ' + limit + ' lines' }]
      const text = line.text.length > 500 ? line.text.slice(0, 500) + '…' : line.text
      lines.push({ kind: line.kind, text })
    }
  }
  return lines
}
/** Compare recorded edit targets within a project. Repeat edits in one chat count once. */
export function sharedFiles(turns) {
  const projects = new Map()
  for (const { projectPath, threadId, files } of turns) {
    if (!projectPath || !threadId) continue
    if (!projects.has(projectPath)) projects.set(projectPath, new Map())
    const paths = projects.get(projectPath)
    for (const path of files ?? []) {
      if (!path) continue
      if (!paths.has(path)) paths.set(path, new Set())
      paths.get(path).add(threadId)
    }
  }
  const shared = []
  for (const [projectPath, paths] of projects) {
    for (const [path, ids] of paths) {
      if (ids.size > 1) shared.push({ path, projectPath, threadIds: [...ids] })
    }
  }
  return shared.sort((a, b) => b.threadIds.length - a.threadIds.length || a.path.localeCompare(b.path))
}

// Keep pasted text on a single line, including paths and chat titles.
function handoffLine(value, limit, fallback = '—') {
  const line = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (line.length <= limit) return line || fallback
  return line.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, '') + '…'
}

function handoffEntry(turn, de) {
  const date = new Date(turn.time)
  const time = turn.time && Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 19).replace('T', ' ') + ' UTC' : (de ? 'Zeit unbekannt' : 'Unknown time')
  const files = turn.files ?? []
  const fields = [
    (de ? 'Projekt: ' : 'Project: ') + handoffLine(turn.projectPath, 240) + '  |  Branch: ' + handoffLine(turn.branch, 100),
    'Chat: ' + handoffLine(turn.title, 150) + '  |  Agent: ' + handoffLine(turn.agent, 50) + '  |  Status: ' + handoffLine(turn.status, 25),
    (de ? 'Auftrag: ' : 'Request: ') + handoffLine(turn.request, 400),
    (de ? 'Antwort: ' : 'Answer: ') + handoffLine(turn.answer, 1000, (de ? 'Kein Text gespeichert' : 'No text recorded')),
  ]
  if (files.length) {
    const paths = files.slice(0, 8).map(path => handoffLine(path, 120))
    if (files.length > paths.length) paths.push('+' + (files.length - paths.length) + (de ? ' weitere' : ' more'))
    fields.push((de ? 'Bearbeitete Dateien: ' : 'Edit targets: ') + paths.join(', '))
  }
  // An indented code block inside a quote keeps even Markdown links and HTML literal.
  return '## ' + time + '\n\n' + fields.map(line => '>     ' + line).join('\n')
}

/** Prefer recent turns when space runs out. Never cut a turn in the middle of a field. */
export function buildHandoff(turns, locale = 'en') {
  const de = locale === 'de'
  if (!turns.length) return ''
  const entries = []
  let space = 16000 - 160 // reserve room for the heading and omission count
  for (const turn of [...turns].sort((a, b) => b.time - a.time)) {
    const entry = handoffEntry(turn, de)
    if (entry.length + 2 > space) break
    space -= entry.length + 2
    entries.push(entry)
  }
  const omitted = turns.length - entries.length
  let heading = de ? '# Übergabe aus Flight Recorder' : '# Flight Recorder handoff'
  if (omitted) {
    heading += '\n\n' + omitted + (de
      ? (omitted === 1 ? ' frühere Runde ausgelassen.' : ' frühere Runden ausgelassen.')
      : (omitted === 1 ? ' earlier turn' : ' earlier turns') + ' omitted for length.')
  }
  return [heading, ...entries.reverse()].join('\n\n')
}


// The timeline uses the start of each turn, including turns still in progress.
const periods = { '15m': 15, '1h': 60, '24h': 1440, '7d': 10080, All: 0 }
const statuses = {
  done: ['Completed', 'circle-check'], error: ['Failed', 'circle-alert'],
  stopped: ['Stopped', 'circle-stop'], running: ['Running', 'activity'],
  waiting: ['Waiting', 'clock'], unknown: ['Unknown', 'circle-help'],
}
const agentName = id => ({ claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode', deepseek: 'DeepSeek',
  kimi: 'Kimi', zai: 'GLM', minimax: 'MiniMax', custom: 'Custom' })[id] || id
const basename = path => path.split(/[\\/]/).filter(Boolean).pop() || path || 'No project'
export function duration(ms) {
  if (ms == null) return ''
  if (ms === 0) return '0s'
  if (ms < 1000) return '<1s'
  const s = Math.round(ms / 1000)
  if (s >= 3600) return Math.floor(s / 3600) + 'h ' + Math.floor(s / 60) % 60 + 'm ' + s % 60 + 's'
  return s < 60 ? s + 's' : Math.floor(s / 60) + 'm ' + s % 60 + 's'
}

/** A live message has no final duration yet. Use the same start as Mango's elapsedMs. */
export function liveStart(turn) {
  return turn.elapsedMs == null && (turn.status === 'running' || turn.status === 'waiting')
    && turn.started > 0 ? turn.started : null
}

function countLines(patches) {
  let added = 0
  let removed = 0
  for (const patch of patches || []) {
    for (const line of patch) {
      if (line?.kind === 'add') added++
      if (line?.kind === 'del') removed++
    }
  }
  return { added, removed }
}

const measured = n => Number.isFinite(n) && n >= 0 ? n : null

/** Count each reply once, never adding a cumulative live snapshot to its final usage. */
export function chatAnalytics(turns, live) {
  const paths = new Set()
  let input = 0, output = 0, cost = 0, tokenReports = 0, costReports = 0
  let added = 0, removed = 0, failed = 0, toolErrors = 0, edits = 0, patches = 0
  const rows = []
  for (const turn of turns) {
    const usage = turn.usage ?? (live?.id === turn.id && liveStart(turn) ? live.usage : null)
    const received = measured(usage?.input)
    const sent = measured(usage?.output)
    const price = measured(usage?.costUsd)
    const tokens = received == null && sent == null ? null : (received ?? 0) + (sent ?? 0)
    if (tokens != null) {
      input += received ?? 0
      output += sent ?? 0
      tokenReports++
    }
    if (price != null) {
      cost += price
      costReports++
    }
    if (turn.status === 'error') failed++
    for (const tool of turn.tools) {
      if (tool.status === 'error') toolErrors++
      if (tool.status === 'ok' && ['write', 'edit'].includes(tool.tool)) edits++
    }
    for (const path of turn.files) paths.add(path)
    for (const group of turn.patches.values()) {
      const lines = countLines(group)
      added += lines.added
      removed += lines.removed
      patches += group.length
    }
    rows.push({ turn, tokens, costUsd: price })
  }
  return {
    rows, input, output, tokenReports, costReports,
    tokens: tokenReports ? input + output : null, costUsd: costReports ? cost : null,
    files: paths.size, added, removed, edits, patches, failed, toolErrors,
  }
}

export function activityBins(turns, start, end, size = 48) {
  const width = Math.max(1, (end - start + 1) / size)
  const bins = Array.from({ length: size }, (_, i) => ({
    from: Math.ceil(start + width * i), until: Math.ceil(start + width * (i + 1)), count: 0, errors: 0,
  }))
  for (const turn of turns) {
    if (turn.time < start || turn.time > end) continue
    const bin = bins[Math.min(size - 1, Math.floor((turn.time - start) / width))]
    bin.count++
    if (turn.status === 'error') bin.errors++
  }
  return bins
}

/** Input is newest first. Map insertion order ranks chats by their latest matching turn. */
export function chatFolders(turns) {
  const groups = new Map()
  for (const turn of turns) {
    if (!groups.has(turn.threadId)) groups.set(turn.threadId, [])
    groups.get(turn.threadId).push(turn)
  }
  return [...groups.values()]
}

// Match Mission Control's boardStatus. A chat's state is independent of each turn's outcome.
const chatStates = {
  finished: ['Finished', 'Unread result', 'Ungelesenes Ergebnis'],
  running: ['Running', 'Agent is working', 'Agent arbeitet'],
  waiting: ['Needs you', 'Waiting for approval or an answer', 'Wartet auf Freigabe oder Antwort'],
  queued: ['Queued', 'Waiting to start', 'In der Warteschlange'],
  working: ['Idle', 'Ready for another prompt', 'Bereit für den nächsten Prompt'],
  error: ['Failed', 'Last run failed', 'Letzter Lauf fehlgeschlagen'],
  done: ['Done', 'Marked done', 'Als erledigt markiert'],
}

export function chatState(thread) {
  const { status, seen, archived } = thread
  const messages = Array.isArray(thread.messages) ? thread.messages : []
  if (status === 'running' && messages.some(m => Array.isArray(m?.parts) &&
    m.parts.some(p => p?.type === 'approval' && p.state === 'pending'))) return 'waiting'
  if (!archived && !seen && (status === 'working' || status === 'done')) {
    const last = messages.findLast(m => m && !m.idle)
    if (last?.role === 'agent' && (last.outcome === 'done' || (!last.outcome && seen === false))) return 'finished'
  }
  return Object.hasOwn(chatStates, status) ? status : 'working'
}

export function countChats(turns, states) {
  const counts = { all: 0 }
  const seen = new Set()
  for (const { threadId } of turns) {
    if (seen.has(threadId)) continue
    seen.add(threadId)
    const key = states.get(threadId)
    counts[key] = (counts[key] || 0) + 1
    counts.all++
  }
  return counts
}

// Only the fields used for display may cross windows. In particular, never spread
// a message or tool part here. They can contain thought blocks, output or answers.
export function windowThread(thread, reading) {
  const { id, title, projectPath, parentId, agent, model, branch, worktree, seen, status } = thread
  const pictures = group => chatPictures(group).map(({ path, mime, name }) => ({ path, mime, name }))
  const messages = []
  for (const m of thread.messages ?? []) {
    if (!m || !['user', 'agent'].includes(m.role)) continue
    const parts = []
    for (const p of m.parts ?? []) {
      if (p?.type === 'text' || p?.type === 'notice') parts.push({ type: p.type, text: p.text, level: p.level })
      if (p?.type === 'approval') parts.push({ type: p.type, state: p.state })
      if (p?.type !== 'tool') continue
      const { tool, target, status, summary, childId } = p
      const diff = Array.isArray(p.diff) ? p.diff.filter(Boolean).map(({ kind, text }) => ({ kind, text })) : undefined
      parts.push({ type: 'tool', tool, target, status, summary, childId, diff, images: pictures(p.images) })
    }
    const { role, createdAt, elapsedMs, idle, outcome } = m
    const u = m.usage ?? (reading?.id === JSON.stringify([id, m.id]) ? reading.usage : null)
    const usage = u && { input: u.input, output: u.output, costUsd: u.costUsd }
    messages.push({ id: m.id, role, createdAt, elapsedMs, idle, outcome, parts, usage, attachments: pictures(m.attachments) })
  }
  return { id, title, projectPath, parentId, agent, model, branch, worktree, seen, status, messages }
}

function localChats(mango) {
  const chats = new Map(mango.chat.list().map(t => [t.id, t]))
  const store = mango.stores?.threads
  const tabs = new Set([...(store?.tabs ?? []), ...(mango.stores?.byId?.('windows')?.chats ?? [])])
  for (const t of store?.threads ?? []) {
    if (tabs.has(t.id) || ['running', 'waiting', 'queued'].includes(t.status)) chats.set(t.id, t)
  }
  return chats
}

// Only mounted recorders subscribe. Send changed chats directly to each subscriber,
// with a full refresh on reconnect. A remote chat is never sent on to another peer.
export function windowLink(mango, readings) {
  const windows = mango.stores?.byId?.('windows')
  const peers = mango.vue.ref(new Map())
  const local = () => localChats(mango)
  const self = windows?.self
  const show = id => mango.chat.show(id)
  if (!self || !globalThis.BroadcastChannel) return { threads: local, show }
  const name = 'mango.flight-recorder.v2'
  const bus = new BroadcastChannel(name)
  const inbox = new BroadcastChannel(name + '.' + self)
  const sent = new Map()
  const last = new Map()
  let cache = new WeakMap()
  function release(owner) {
    clearTimeout(sent.get(owner)?.expiry)
    sent.delete(owner)
    if (!sent.size) cache = new WeakMap()
  }
  const announce = type => bus.postMessage({ type, from: self })
  const direct = (to, packet) => {
    const out = new BroadcastChannel(name + '.' + to)
    try { out.postMessage({ ...packet, from: self }) } finally { out.close() }
  }
  function publish(to, refresh) {
    const previous = refresh ? null : sent.get(to)?.values
    const values = new Map()
    const changed = []
    for (const thread of local().values()) {
      if (thread.archived) continue
      if (!cache.has(thread)) cache.set(thread, mango.vue.computed(() =>
        JSON.stringify(windowThread(thread, readings.value.get(thread.id)))))
      const json = cache.get(thread).value
      values.set(thread.id, json)
      if (previous?.get(thread.id) !== json) changed.push(json)
    }
    const removed = previous ? [...previous.keys()].filter(id => !values.has(id)) : []
    direct(to, { type: 'update', changed, removed, reset: !previous })
    clearTimeout(sent.get(to)?.expiry)
    sent.set(to, { values, expiry: setTimeout(() => release(to), 30000) })
  }
  let timer, subscribers = 0
  function forget(owner) {
    last.delete(owner)
    peers.value.delete(owner)
    release(owner)
  }
  bus.onmessage = ({ data }) => {
    if (typeof data?.from !== 'string' || data.from === self) return
    if (data.type === 'bye') forget(data.from)
    if (data.type === 'stop') release(data.from)
    if (data.type === 'start' || data.type === 'poll') publish(data.from, data.type === 'start')
  }
  inbox.onmessage = ({ data }) => {
    if (typeof data?.from !== 'string' || data.from === self) return
    if (data.type === 'refresh') return publish(data.from, true)
    if (data.type === 'show' && local().has(data.id)) return show(data.id)
    if (data.type !== 'update' || !subscribers) return
    const owner = data.from
    if (!data.reset && !last.has(owner)) return direct(owner, { type: 'refresh' })
    last.set(owner, Date.now())
    if (data.reset) peers.value.set(owner, new Map())
    const chats = peers.value.get(owner)
    for (const id of data.removed) chats.delete(id)
    for (const json of data.changed) {
      const t = JSON.parse(json)
      chats.set(t.id, { ...t, owner })
    }
  }
  function poll() {
    announce('poll')
    for (const [owner, time] of last) if (Date.now() - time > 30000) forget(owner)
  }
  function subscribe() {
    if (++subscribers === 1) {
      announce('start')
      timer = setInterval(poll, 1800)
    }
  }
  function unsubscribe() {
    if (subscribers && --subscribers === 0) {
      clearInterval(timer)
      announce('stop')
      last.clear()
      peers.value.clear()
    }
  }
  const bye = () => announce('bye')
  globalThis.addEventListener?.('pagehide', bye)
  mango.onDispose(() => {
    subscribers = 0
    clearInterval(timer)
    globalThis.removeEventListener?.('pagehide', bye)
    bye()
    inbox.close()
    bus.close()
    for (const owner of sent.keys()) release(owner)
  })
  return {
    subscribe, unsubscribe,
    threads() {
      const chats = local()
      for (const remote of peers.value.values()) {
        for (const [id, thread] of remote) if (!chats.has(id)) chats.set(id, thread)
      }
      return chats
    },
    show(id, owner) {
      if (!owner) return show(id)
      direct(owner, { type: 'show', id })
      return windows.focus(owner)
    },
  }
}

// Resolve the originating prompt only when Mango recorded an explicit delegation.
export function agentTree(turns, threadId) {
  const chats = new Map(chatFolders(turns).map(group => [group[0].threadId, group]))
  const children = new Map()
  const parents = new Map()
  const origins = new Map()
  for (const [id, group] of chats) {
    if (group[0].parentId) parents.set(id, group[0].parentId)
    for (const turn of group) {
      for (const child of turn.childIds) {
        if (!origins.has(child)) origins.set(child, turn)
      }
    }
  }
  for (const [id, parent] of parents) {
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent).push(id)
  }
  const ancestors = new Set()
  let root = threadId
  while (chats.has(parents.get(root)) && !ancestors.has(root)) {
    ancestors.add(root)
    root = parents.get(root)
  }
  const rows = []
  const seen = new Set()
  const visit = (id, depth) => {
    if (seen.has(id) || !chats.has(id)) return
    seen.add(id)
    const origin = origins.get(id)
    rows.push({ turn: chats.get(id)[0], depth, origin: origin?.threadId === parents.get(id) ? origin : null })
    for (const child of children.get(id) || []) visit(child, depth + 1)
  }
  visit(root, 0)
  return rows
}

export function replaySteps(turn) {
  const steps = []
  if (turn.promptNumber != null) steps.push({ kind: 'request', text: turn.request })
  for (const step of turn.events) {
    if (step.kind === 'tool') steps.push({ ...step, tool: turn.tools[step.index] })
    else steps.push(step)
  }
  steps.push({ kind: 'outcome', status: turn.status })
  return steps
}

export function comparisonPictures(turns) {
  const pictures = []
  for (const t of [...turns].reverse()) {
    const existing = [...t.requestPictures, ...t.answerPictures]
    const before = linkedPictures(t.request, existing, true)
    const after = linkedPictures(t.answer, [...existing, ...before], true)
    for (const pic of [...t.requestPictures, ...before, ...t.answerPictures, ...after]) {
      pictures.push({ ...pic, base: t.worktree || t.projectPath || null, prompt: t.promptNumber })
    }
  }
  return pictures
}

export function dashboardRows(turns, group, readings = new Map()) {
  const groups = new Map()
  for (const t of turns) {
    const key = t[group]
    if (!groups.has(key)) groups.set(key, [])
    const live = readings.get(t.threadId)
    groups.get(key).push(!t.usage && liveStart(t) && live?.id === t.id ? { ...t, usage: live.usage } : t)
  }
  return [...groups].map(([key, entries]) => {
    const stats = chatAnalytics(entries)
    const timed = entries.filter(t => t.promptNumber != null && t.elapsedMs != null)
    return {
      key, count: entries.length, chats: new Set(entries.map(t => t.threadId)).size,
      duration: timed.length ? timed.reduce((n, t) => n + t.elapsedMs, 0) : null,
      partial: timed.length < entries.filter(t => t.promptNumber != null).length,
      tokens: stats.tokens, tokenReports: stats.tokenReports, costUsd: stats.costUsd, costReports: stats.costReports,
      failed: stats.failed, toolErrors: stats.toolErrors, added: stats.added, removed: stats.removed,
      edits: stats.edits, patches: stats.patches,
    }
  }).sort((a, b) => b.count - a.count)
}

export function activate(mango) {
  const german = /^de(?:-|$)/i.test(globalThis.document?.documentElement?.lang || '')
  const say = (en, de) => german ? de : en
  const statusName = key => german ? {
    done: 'Fertig', error: 'Fehler', stopped: 'Gestoppt', running: 'Läuft', waiting: 'Wartet', unknown: 'Unbekannt',
  }[key] : statuses[key][0]
  const locale = say('en', 'de')
  const timestamps = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium' })
  const times = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const dates = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' })
  const days = new Intl.DateTimeFormat(locale, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' })
  const clock = time => times.format(time)
  const dateLabel = time => dates.format(time)
  const dateTime = time => dateLabel(time) + ' ' + clock(time)
  const intervalLabel = ({ from, until }) => {
    const format = days.format(from) === days.format(until) ? clock : dateTime
    return format(from) + ' – ' + format(until)
  }
  const { h, defineComponent, ref, computed, watch, onMounted, onUnmounted } = mango.vue
  const recorderIcon = 'plane'
  const icon = icon => h(mango.ui.components.Icon, { icon })
  const box = (cls, children, props) => h('div', { class: 'fr-' + cls, ...props }, children)
  const button = (cls, label, onClick, attrs) => h('button', { type: 'button', class: 'fr-' + cls, onClick, ...attrs }, label)
  const tag = turn => h('span', { class: 'fr-status', 'data-status': turn.status }, [
    icon(statuses[turn.status][1]), statusName(turn.status),
  ])
  mango.theme.addStyles(styles)
  const savedStates = mango.storage.get('chatStates')
  const included = ref(Array.isArray(savedStates) ? savedStates.filter(key => Object.hasOwn(chatStates, key)) : [])
  const setStates = keys => {
    included.value = keys.length === Object.keys(chatStates).length ? [] : keys
    try { mango.storage.set('chatStates', included.value) }
    catch { mango.ui.toast({ title: say('Could not save chat filters', 'Chatfilter konnten nicht gespeichert werden'), kind: 'warning' }) }
  }
  const saved = mango.storage.get('mark')
  const mark = ref(Number.isFinite(saved) && saved > 0 && saved <= Date.now() ? saved : 0)
  const setMark = time => {
    try {
      mango.storage.set('mark', time)
      mark.value = time
      mango.ui.toast({ title: time ? say('Marked ', 'Zeitmarke gesetzt um ') + clock(time) : say('Time mark cleared', 'Zeitmarke entfernt') })
    } catch {
      mango.ui.toast({ title: say('Could not save the time mark', 'Zeitmarke konnte nicht gespeichert werden'), kind: 'error' })
    }
  }
  // Usage events replace the last reading. Mango saves the final reading on turn-end.
  const readings = ref(new Map())
  mango.chat?.onAgentEvent?.((id, event) => {
    if (event.type === 'turn-end') readings.value.delete(id)
    if (event.type !== 'usage' || !event.usage) return
    const reply = mango.chat.get(id)?.messages?.at(-1)
    if (reply?.role === 'agent' && reply.id) {
      readings.value.set(id, { id: JSON.stringify([id, reply.id]), usage: { ...event.usage } })
    }
  })
  const link = windowLink(mango, readings)
  const target = ref('')
  let targetTimeout
  mango.onDispose(() => clearTimeout(targetTimeout))
  const timers = new Set()
  mango.onDispose(() => {
    for (const timer of timers) clearInterval(timer)
    timers.clear()
  })
  // Only mounted for the open prompt. Native dialogs keep focus and handle Escape.
  const Picture = defineComponent({
    props: ['picture', 'base', 'flat'],
    setup(props) {
      const dialog = ref(null)
      const src = ref('')
      const loading = ref(false)
      watch([() => props.picture.path, () => props.picture.thumb, () => props.picture.mime, () => props.base], async (_, old, invalidate) => {
        const pic = props.picture
        let live = true
        invalidate(() => { live = false })
        src.value = pic.thumb || ''
        loading.value = true
        try {
          if (!pic.path || !mango.backend?.call) return
          const image = pic.linked
            ? await mango.backend.call('chat_image', { path: pic.path, base: props.base })
            : { mime: pic.mime, data: await mango.backend.call('attachment_read', { path: pic.path }) }
          if (live && rasterMime.test(image?.mime) && typeof image.data === 'string' && image.data) {
            src.value = 'data:' + image.mime + ';base64,' + image.data
          }
        } catch {
          // A removed attachment may still have a saved thumbnail.
        } finally {
          if (live) loading.value = false
        }
      }, { immediate: true })
      const close = () => dialog.value?.close()
      return () => {
        const pic = props.picture
        const caption = [icon('image'), h('span', pic.name)]
        if (!src.value) return box('missing', [...caption, loading.value ? '…' : say('Unavailable', 'Nicht verfügbar')])
        if (props.flat) return h('img', { src: src.value, alt: pic.name, onError: () => { src.value = '' } })
        return box('picture', [
          button('thumbnail', [
            h('img', { src: src.value, alt: pic.name, onError: () => {
              src.value = src.value === pic.thumb ? '' : pic.thumb || ''
            } }),
            box('caption', [...caption, icon('maximize-2')]),
          ], () => dialog.value.showModal(), { title: pic.name }),
          h('dialog', { class: 'fr-viewer', ref: dialog, 'aria-label': pic.name,
            onClick: e => { if (e.target === dialog.value) close() },
          }, [
            box('caption', [...caption, button('btn', icon('x'), close, { 'aria-label': say('Close', 'Schließen') })]),
            h('img', { src: src.value, alt: pic.name }),
          ]),
        ])
      }
    },
  })

  // Review data is local to the plugin. Read the latest copy before each change
  // so an edit in one window does not replace unrelated work in another.
  const readNotes = () => {
    const data = mango.storage.get('reviews')
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {}
  }
  const notes = ref(readNotes())
  function saveNote(key, update) {
    try {
      const next = readNotes()
      const value = update(next[key])
      if (value) next[key] = value
      else delete next[key]
      mango.storage.set('reviews', next)
      notes.value = next
      return true
    } catch {
      mango.ui.toast({ title: say('Could not save your review', 'Review konnte nicht gespeichert werden'), kind: 'error' })
      return false
    }
  }
  const reload = e => {
    if (!e.key || e.key.endsWith('.reviews') || e.key === 'reviews') notes.value = readNotes()
  }
  globalThis.addEventListener?.('storage', reload)
  mango.onDispose(() => globalThis.removeEventListener?.('storage', reload))
  const tagKey = id => JSON.stringify(['labels', id])
  const fileKey = (turn, path) => JSON.stringify(['file', turn.id, path])
  const labelsFor = id => notes.value[tagKey(id)] ?? []
  const reviewFor = (turn, path) => notes.value[fileKey(turn, path)] ?? { state: 'open', comments: [] }
  const reviewStates = { open: say('Unreviewed', 'Offen'), reviewed: say('Reviewed', 'Geprüft'), followup: say('Needs changes', 'Nachbessern') }
  const palette = ['#4083dc', '#2b9967', '#c88725', '#d75769', '#9767d5']
  const LabelEditor = defineComponent({
    props: ['id'],
    setup(props) {
      const name = ref('')
      const color = ref(palette[0])
      function change(update) {
        return saveNote(tagKey(props.id), data => {
          const next = update(data ?? [])
          return next.length ? next : null
        })
      }
      function add(e) {
        e.preventDefault()
        const text = name.value.trim()
        if (!text) return
        if (change(list => [...list.filter(l => l.text !== text), { text, color: color.value }])) name.value = ''
      }
      return () => box('editor', [
        h('strong', say('Chat labels', 'Chat-Labels')),
        box('actions', labelsFor(props.id).map(l => button('chip', [dot(l.color), l.text, icon('x')],
          () => change(list => list.filter(item => item.text !== l.text)),
          { 'aria-label': say('Remove ', 'Entfernen · ') + l.text }))),
        h('form', { class: 'fr-actions', onSubmit: add }, [
          h('input', { class: 'fr-input', value: name.value, maxlength: 30, placeholder: say('Label name', 'Labelname'),
            'aria-label': say('Label name', 'Labelname'), onInput: e => { name.value = e.target.value } }),
          h('input', { type: 'color', value: color.value, 'aria-label': say('Color', 'Farbe'),
            onInput: e => { color.value = e.target.value } }),
          h('button', { type: 'submit', class: 'fr-primary', disabled: !name.value.trim() }, say('Save', 'Speichern')),
        ]),
        box('actions', palette.map((c, i) => button('color', dot(c), () => { color.value = c }, {
          'aria-pressed': color.value === c, 'aria-label': say('Color ', 'Farbe ') + (i + 1),
        }))),
      ])
    },
  })
  const dot = color => h('i', { class: 'fr-dot', style: { backgroundColor: color } })
  const Review = defineComponent({
    props: ['turn', 'path'],
    setup(props) {
      const draft = ref('')
      function change(update) {
        return saveNote(fileKey(props.turn, props.path), data => {
          const next = update(data ?? { state: 'open', comments: [] })
          return next.state === 'open' && !next.comments.length ? null : next
        })
      }
      function submit(e) {
        e.preventDefault()
        const text = draft.value.trim()
        if (text && change(r => ({ ...r, comments: [...r.comments, { id: crypto.randomUUID(), text, time: Date.now() }] }))) draft.value = ''
      }
      return () => {
        const { state, comments } = reviewFor(props.turn, props.path)
        const label = say('Comment', 'Kommentar')
        return box('review', [
          h('select', { value: state, 'data-review': state, 'aria-label': 'Review · ' + props.path,
            onChange: e => change(r => ({ ...r, state: e.target.value })) },
          Object.entries(reviewStates).map(([v, text]) => h('option', { value: v }, text))),
          h('details', [
            h('summary', label + (comments.length ? ' · ' + comments.length : ' +')),
            comments.map(c => box('annotation', [
              box('actions', [h('time', dateTime(c.time)),
                button('link', icon('trash-2'), () => change(r => ({ ...r, comments: r.comments.filter(x => x.id !== c.id) })),
                  { 'aria-label': say('Delete comment', 'Kommentar löschen') })]),
              box('plain', c.text),
            ], { key: c.id })),
            h('form', { onSubmit: submit }, [
              h('textarea', { class: 'fr-input', rows: 2, value: draft.value, maxlength: 4000,
                placeholder: say('Local review comment', 'Lokaler Review-Kommentar'), 'aria-label': label,
                onInput: e => { draft.value = e.target.value } }),
              h('button', { type: 'submit', class: 'fr-btn', disabled: !draft.value.trim() }, say('Save', 'Speichern')),
            ]),
          ]),
        ])
      }
    },
  })

  const Replay = defineComponent({
    props: ['turn'],
    setup(props) {
      const steps = computed(() => replaySteps(props.turn))
      const position = ref(0)
      const playing = ref(false)
      let timer
      function pause() {
        playing.value = false
        clearInterval(timer)
        timers.delete(timer)
      }
      function seek(index) {
        pause()
        position.value = Math.max(0, Math.min(index, steps.value.length - 1))
      }
      function play() {
        if (playing.value) return pause()
        if (position.value >= steps.value.length - 1) position.value = 0
        playing.value = true
        timer = setInterval(() => {
          if (position.value < steps.value.length - 1) position.value++
          if (position.value >= steps.value.length - 1) pause()
        }, 2000)
        timers.add(timer)
      }
      onUnmounted(pause)
      watch(() => steps.value.length, n => { if (position.value >= n) seek(n - 1) })
      const titles = { request: 'Prompt', text: say('Response', 'Antwort'), notice: say('Notice', 'Hinweis'),
        approval: say('Approval', 'Freigabe'), outcome: say('Outcome', 'Ergebnis') }
      const title = step => step.tool?.tool ?? titles[step.kind]
      const control = (glyph, name, fn, disabled = false) => button('btn', icon(glyph), fn, { 'aria-label': name, title: name, disabled })
      return () => {
        const t = props.turn
        const n = steps.value.length
        const i = position.value
        const step = steps.value[i]
        const tool = step.tool
        const patch = t.patches.get(step.path)?.[step.patch]
        return box('replay', [
          box('actions', [
            control('chevron-left', say('Previous step', 'Voriger Schritt'), () => seek(i - 1), !i),
            control(playing.value ? 'pause' : 'play', playing.value ? 'Pause' : say('Play', 'Abspielen'), play, n < 2),
            control('chevron-right', say('Next step', 'Nächster Schritt'), () => seek(i + 1), i === n - 1),
            h('input', { type: 'range', min: 0, max: n - 1, value: i, 'aria-label': say('Step', 'Schritt'),
              onInput: e => seek(Number(e.target.value)) }),
            h('span', (i + 1) + ' / ' + n),
          ]),
          box('stage', [
            box('actions', [h('strong', title(step)), tool?.status || step.state || step.level,
              step.kind === 'outcome' && tag(t), step.kind === 'outcome' && duration(t.elapsedMs)]),
            tool && h('code', tool.target),
            box('plain', tool?.summary || step.text),
            patch && diffLines([patch]),
          ], { 'aria-live': 'polite' }),
          box('steps', steps.value.map((s, j) => button('step', [
            h('small', String(j + 1)), h('strong', title(s)),
            h('span', (s.tool?.target || s.text || s.state || statusName(t.status)).slice(0, 180)),
          ], () => seek(j), { 'aria-current': i === j }))),
        ])
      }
    },
  })
  function diffLines(patches) {
    const lines = recordedDiff(patches, 200, locale)
    return box('diff', lines.length ? lines.map(line =>
      box('line', [(line.kind === 'add' ? '+ ' : line.kind === 'del' ? '− ' : '  ') + line.text], { 'data-kind': line.kind }))
      : say('No recorded diff lines.', 'Kein Diff gespeichert.'))
  }
  const Compare = defineComponent({
    props: ['pictures'],
    setup(props) {
      const left = ref(0)
      const right = ref(Math.max(0, props.pictures.length - 1))
      const split = ref(50)
      const before = say('Before', 'Vorher')
      const after = say('After', 'Nachher')
      const picker = (name, selection) => h('label', [name,
        h('select', { value: selection.value, 'aria-label': name, onChange: e => { selection.value = Number(e.target.value) } },
          props.pictures.map((p, i) => h('option', { value: i }, (p.prompt ? '#' + p.prompt + ' · ' : '') + p.name))),
      ])
      watch(() => props.pictures.length, n => {
        if (left.value >= n) left.value = 0
        if (right.value >= n || right.value === left.value) right.value = Math.max(0, n - 1)
      })
      const picture = p => h(Picture, { picture: p, base: p.base, flat: true })
      return () => {
        const pics = props.pictures
        if (!pics.length) return box('muted', say('No pictures in this chat.', 'Keine Bilder in diesem Chat.'))
        if (pics.length === 1) return box('editor', [
          box('muted', say('A comparison needs two pictures.', 'Für den Vergleich brauchst du zwei Bilder.')),
          h(Picture, { picture: pics[0], base: pics[0].base }),
        ])
        return box('editor', [
          box('pickers', [picker(before, left), picker(after, right)]),
          box('compare', [
            box('layer', [picture(pics[right.value])], { style: { clipPath: 'inset(0 0 0 ' + split.value + '%)' } }),
            box('layer', [picture(pics[left.value])], { style: { clipPath: 'inset(0 ' + (100 - split.value) + '% 0 0)' } }),
            h('i', { style: { left: split.value + '%' } }, [icon('arrow-left-right')]),
            h('input', { type: 'range', min: 0, max: 100, value: split.value, 'aria-label': before + ' / ' + after,
              onInput: e => { split.value = Number(e.target.value) } }),
          ]),
        ])
      }
    },
  })

  const Recorder = defineComponent({
    name: 'FlightRecorder',
    setup() {
      const now = ref(Date.now())
      // The clock is read only by mounted timer components. A tick does not rebuild the timeline.
      const tick = ref(now.value)
      const Stopwatch = defineComponent({
        props: ['start', 'base'],
        setup(props) {
          return () => h('span', { class: 'fr-live', title: say('Live elapsed time', 'Laufende Zeit') },
            duration((props.base ?? 0) + Math.max(0, tick.value - props.start)))
        },
      })
      const turnTime = turn => liveStart(turn)
        ? h(Stopwatch, { start: turn.started }) : duration(turn.elapsedMs) || '—'

      let timer
      onMounted(() => {
        link.subscribe?.()
        timer = setInterval(() => {
          tick.value = Date.now()
          if (Math.abs(tick.value - now.value) >= 30000) now.value = tick.value
        }, 1000)
        timers.add(timer)
      })
      onUnmounted(() => {
        link.unsubscribe?.()
        clearInterval(timer)
        timers.delete(timer)
      })

      const period = ref(mark.value ? 'Since mark' : '24h')
      const file = ref('')
      const query = ref('')
      const project = ref('')
      const agent = ref('')
      const status = ref('')
      const edits = ref(false)
      const overlap = ref(false)
      const showChildren = ref(false)
      const openFolders = ref(new Set())
      const slice = ref(null)
      const focus = ref('')
      const diffPath = ref('')
      const view = ref('')
      const labelFilter = ref('')
      const reviewFilter = ref('')
      const labelOptions = computed(() => [...new Set([...threads.value.values()]
        .filter(t => !t.archived && (!t.parentId || showChildren.value))
        .flatMap(t => labelsFor(t.id).map(l => l.text)))].sort())
      const selected = ref(new Set())
      const selecting = ref(false)
      const panel = ref('')
      const preview = ref(null)
      const expanded = ref(false)
      const limit = ref(80)
      const list = ref(null)

      // A token streamed into one chat should not reparse all the other histories.
      const threads = computed(link.threads)
      const showChat = id => link.show(id, threads.value.get(id)?.owner)
      const cache = new WeakMap()
      const children = computed(() => [...threads.value.values()].filter(t => t.parentId && !t.archived && t.messages?.some(m => m.role === 'agent')))
      const turns = computed(() => {
        const all = []
        for (const thread of threads.value.values()) {
          if (thread.parentId && !showChildren.value) continue
          if (!cache.has(thread)) cache.set(thread, computed(() => threadTurns(thread, thread.parentId ? threads.value : null)))
          for (const turn of cache.get(thread).value) all.push(turn)
        }
        return all.sort((a, b) => b.time - a.time)
      })
      const projects = computed(() => [...new Set(turns.value.map(t => t.projectPath).filter(Boolean))].sort())
      const projectLabel = path => projects.value.some(p => p !== path && basename(p) === basename(path)) ? path : basename(path)
      const agents = computed(() => [...new Set(turns.value.map(t => t.agent))].sort())
      const start = computed(() => periods[period.value] ? now.value - periods[period.value] * 60000 : 0)
      watch(mark, value => {
        if (!value && period.value === 'Since mark') period.value = '24h'
      })
      const states = computed(() => {
        const result = new Map()
        for (const thread of threads.value.values()) {
          if (!thread.archived && (!thread.parentId || showChildren.value)) result.set(thread.id, chatState(thread))
        }
        return result
      })
      const candidates = computed(() => filterTurns(turns.value, {
        sinceMark: period.value === 'Since mark' ? mark.value : 0, file: file.value,
        after: slice.value?.start ?? start.value, query: query.value, projectPath: project.value,
        agent: agent.value, status: status.value, editsOnly: edits.value,
      }).filter(t => (!labelFilter.value || labelsFor(t.threadId).some(l => l.text === labelFilter.value)) &&
        (!reviewFilter.value || t.files.some(path => reviewFor(t, path).state === reviewFilter.value))))
      const counts = computed(() => countChats(candidates.value, states.value))
      const matches = computed(() => included.value.length
        ? candidates.value.filter(t => included.value.includes(states.value.get(t.threadId)))
        : candidates.value)
      const shared = computed(() => sharedFiles(matches.value))
      const sharedIndex = computed(() => new Map(shared.value.map(f => [JSON.stringify([f.projectPath, f.path]), f.threadIds.length])))
      const chatCount = (turn, file) => sharedIndex.value.get(JSON.stringify([turn.projectPath, file]))
      const overlapping = computed(() => matches.value.filter(t => t.files.some(f => chatCount(t, f))))
      const series = computed(() => overlap.value ? overlapping.value : matches.value)
      const shown = computed(() => slice.value ? series.value.filter(t =>
        t.time >= slice.value.from && t.time < slice.value.until) : series.value)
      const folders = computed(() => chatFolders(shown.value))
      const current = computed(() => shown.value.find(t => t.id === focus.value) || shown.value[0])
      // Filters narrow the timeline. Keep the whole conversation available for context.
      const conversation = computed(() => {
        const id = current.value?.threadId
        return turns.value.filter(turn => turn.threadId === id)
      })
      const openId = ref(null)
      const activeTurn = computed(() => conversation.value.find(turn => turn.id === openId.value) || current.value)
      const detail = ref(null)
      const revealTurn = () => mango.vue.nextTick(() => {
        const pane = detail.value
        const heading = pane?.querySelector('.fr-envelope[aria-expanded=true]')
        if (!heading) return
        const offset = heading.getBoundingClientRect().top - pane.getBoundingClientRect().top
        if (offset < 0 || offset > pane.clientHeight / 2) pane.scrollTop += offset - 12
      })
      watch(() => current.value?.id, () => {
        openId.value = null
        revealTurn()
      })
      watch(() => activeTurn.value?.id, () => { diffPath.value = ''; view.value = '' })
      const picked = computed(() => shown.value.filter(t => selected.value.has(t.id)))
      const filtered = computed(() => labelFilter.value || reviewFilter.value || showChildren.value || included.value.length || file.value || query.value || project.value || agent.value || status.value || edits.value || overlap.value || slice.value)
      watch(showChildren, visible => {
        preview.value = null
        selected.value.clear()
        if (!shown.value.some(t => t.id === focus.value)) {
          focus.value = ''
          expanded.value = false
        }
        if (!visible) {
          if (view.value === 'tree') view.value = ''
          if (!agents.value.includes(agent.value)) agent.value = ''
          if (!projects.value.includes(project.value)) project.value = ''
        }
      })
      watch([reviewFilter, labelFilter, included, period, file, query, project, agent, status, edits], () => { overlap.value = false })
      watch([reviewFilter, labelFilter, included, period, file, query, project, agent, status, edits, overlap], () => { slice.value = null })
      watch([reviewFilter, labelFilter, included, period, file, query, project, agent, status, edits, overlap, slice], () => {
        selected.value.clear()
        focus.value = ''
        expanded.value = false
        preview.value = null
        limit.value = 80
        openFolders.value.clear()
        if (shown.value.length) openFolders.value.add(shown.value[0].threadId)
        if (list.value) list.value.scrollTop = 0
      })
      watch(() => folders.value[0]?.[0].threadId, (first, previous) => {
        if (first && !previous) openFolders.value.add(first)
      }, { immediate: true })
      const reset = (keepPreference = false) => {
        showChildren.value = false
        if (keepPreference === true) included.value = []
        else if (included.value.length) setStates([])
        labelFilter.value = reviewFilter.value = ''
        file.value = query.value = project.value = agent.value = status.value = ''
        edits.value = overlap.value = false
        slice.value = null
      }
      const choose = turn => {
        panel.value = ''
        preview.value = null
        focus.value = turn.id
        openId.value = null
        expanded.value = true
        revealTurn()
      }
      function jump(threadId, turnId) {
        view.value = ''
        const thread = threads.value.get(threadId)
        if (!thread) return
        if (thread.parentId) showChildren.value = true
        const turn = turns.value.find(t => turnId ? t.id === turnId : t.threadId === threadId)
        if (!turn) return
        if (!shown.value.includes(turn)) {
          const childrenVisible = showChildren.value
          reset(true)
          showChildren.value = childrenVisible
          period.value = 'All'
        }
        mango.vue.nextTick(() => {
          limit.value = Math.max(limit.value, folders.value.findIndex(g => g[0].threadId === threadId) + 1)
          openFolders.value.add(threadId)
          choose(turn)
          mango.vue.nextTick(() => list.value?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' }))
        })
      }
      watch([target, threads], () => {
        if (!target.value) return
        const thread = threads.value.get(target.value)
        if (thread?.archived || !thread?.messages?.some(m => m?.role === 'agent')) return
        clearTimeout(targetTimeout)
        target.value = ''
        jump(thread.id)
      }, { immediate: true })
      const toggle = id => {
        selecting.value = true
        preview.value = null
        if (selected.value.has(id)) selected.value.delete(id)
        else selected.value.add(id)
      }
      const handoff = () => {
        panel.value = ''
        preview.value = buildHandoff(picked.value.length ? picked.value : [activeTurn.value], locale)
        expanded.value = true
      }
      const closePreview = () => {
        preview.value = null
        expanded.value = false
      }
      const copy = async () => {
        try {
          await navigator.clipboard.writeText(preview.value)
          mango.ui.toast({ title: say('Handoff copied', 'Übergabe kopiert'), kind: 'success' })
        } catch {
          mango.ui.toast({ title: say('Select the preview and copy it manually', 'Vorschau markieren und manuell kopieren'), kind: 'warning' })
        }
      }

      function chart() {
        const items = series.value
        const end = slice.value?.end ?? Math.max(now.value, items[0]?.time || 0)
        const earliest = items.at(-1)?.time || end
        const from = slice.value?.start ?? (start.value || Math.min(earliest, end - 60000))
        const bins = activityBins(items, from, end, period.value === '15m' ? 15 : period.value === '1h' ? 30 : 48)
        const peak = Math.max(1, ...bins.map(b => b.count))
        const label = end - from > 86400000 ? dateLabel : clock
        return box('chart', [
          box('bars', bins.map(bin => {
            const title = timestamps.format(bin.from) + ' – ' + timestamps.format(bin.until)
              + ' · ' + bin.count + (bin.count === 1 ? say(' turn', ' Runde') : say(' turns', ' Runden')) + ' · ' + bin.errors + say(' failed', ' fehlgeschlagen')
            const active = slice.value && bin.from === slice.value.from
            return button('bin', h('span', {
              style: { height: Math.max(5, bin.count / peak * 100) + '%', '--failed': bin.count ? bin.errors / bin.count * 100 + '%' : '0%' },
            }), () => { slice.value = active ? null : { ...bin, start: from, end } }, {
              disabled: !bin.count && !active, title, 'aria-label': title, 'aria-pressed': !!active,
            })
          })),
          box('axis', [0, 1, 2, 3, 4].map(i => h('span', i === 4 && !slice.value ? say('Now', 'Jetzt') : label(from + (end - from) * i / 4)))),
        ])
      }

      function dropdown(label, model, options, name) {
        return h('select', {
          'aria-label': label, title: model.value ? name(model.value) : label,
          value: model.value, onChange: e => { model.value = e.target.value },
        }, [h('option', { value: '' }, label), ...options.map(v => h('option', { value: v }, name(v)))])
      }

      function stateBar() {
        const selected = included.value
        const all = say('All chats', 'Alle Chats')
        return box('states', [
          button('meter', [all, h('b', counts.value.all)], () => setStates([]),
            { 'aria-pressed': !selected.length }),
          ...Object.entries(chatStates).map(([key, [label, en, de]]) => {
            const active = selected.includes(key)
            return button('meter', [h('i'), label, h('b', counts.value[key] || 0)],
              () => setStates(active ? selected.filter(value => value !== key) : [...selected, key]),
              { 'aria-pressed': active, 'data-chat': key, title: say(en, de) })
          }),
        ], { role: 'group', 'aria-label': say('Chat status · select one or more', 'Chatstatus · Mehrfachauswahl möglich') })
      }

      function toolbar() {
        return box('toolbar', [
          dropdown(say('All projects', 'Alle Projekte'), project, projects.value, projectLabel),
          dropdown(say('All agents', 'Alle Agenten'), agent, agents.value, agentName),
          dropdown(say('All turn outcomes', 'Alle Rundenergebnisse'), status, Object.keys(statuses), statusName),
          dropdown(say('All reviews', 'Alle Reviews'), reviewFilter, Object.keys(reviewStates), v => reviewStates[v]),
          (labelOptions.value.length || labelFilter.value) ? dropdown('Labels', labelFilter, labelOptions.value, v => v) : null,
          button('btn', [icon('file-pen'), say('Edits', 'Änderungen')], () => { edits.value = !edits.value }, { 'aria-pressed': edits.value }),
          button('btn', [icon('files'), say('Shared files', 'Gemeinsame Dateien'), h('span', String(shared.value.length))],
            () => { overlap.value = !overlap.value }, {
              'aria-pressed': overlap.value, disabled: !shared.value.length && !overlap.value,
              title: say('Show turns editing files also edited by another chat in these results', 'Zeige Änderungen an Dateien, die mehrere Chats in diesen Ergebnissen bearbeitet haben'),
            }),
          h('label', { class: 'fr-children' }, [
            h('input', { type: 'checkbox', checked: showChildren.value,
              onChange: e => { showChildren.value = e.target.checked } }),
            say('Show subagents', 'Subagenten anzeigen'),
            h('span', { class: 'fr-muted' }, String(children.value.length)),
          ]),
          file.value && button('link fr-target', [h('span', file.value), icon('x')], () => { file.value = '' }, { title: say('Clear file filter', 'Dateifilter entfernen') }),
          filtered.value && button('link', say('Reset', 'Zurücksetzen'), reset),
        ])
      }

      // Keep navigation local to focused timeline buttons so Mango shortcuts still work.
      function onRowKey(event, t) {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
        if (event.key === ' ') {
          event.preventDefault()
          if (!event.repeat) toggle(t.id)
          return
        }
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
        event.preventDefault()
        const entries = [...list.value.querySelectorAll('.fr-entry')]
        const next = entries.indexOf(event.currentTarget) + (event.key === 'ArrowDown' ? 1 : -1)
        if (!entries[next]) return
        entries[next].focus()
        preview.value = null
        focus.value = entries[next].dataset.turnId
        openId.value = null
      }

      const promptLabel = t => t.promptNumber == null
        ? say('Agent update', 'Agentenmeldung')
        : 'Prompt #' + t.promptNumber

      function row(t) {
        const label = promptLabel(t)
        return box('row', [
          selecting.value && h('input', { type: 'checkbox',
            'aria-label': say('Include in handoff · ', 'Zur Übergabe hinzufügen · ') + t.title + ' · ' + label,
            checked: selected.value.has(t.id), onChange: () => toggle(t.id) }),
          button('entry', [
            box('summary', [
              box('name', [h('span', label), h('time', { title: t.time ? timestamps.format(t.time) : '' }, t.time ? dateTime(t.time) : '—')]),
              box('excerpt', (t.request || t.requestPictures[0]?.name || t.answer || t.answerPictures[0]?.name || say('No text', 'Kein Text')).slice(0, 250)),
            ]),
            box('state', [t.status !== 'done' && tag(t), turnTime(t)]),
          ], () => choose(t), {
            'data-turn-id': t.id, 'aria-current': t.id === current.value?.id ? 'true' : null,
            onKeydown: event => onRowKey(event, t),
            title: say('↑ ↓ Browse · Space to select · Enter to view', '↑ ↓ Blättern · Leertaste zum Auswählen · Eingabe zum Öffnen'),
          }),
        ], { key: t.id })
      }

      function chatTime(turn, compact = false) {
        const { totalMs, timedPrompts } = turn.timing
        if (!turn.promptCount) return null
        const active = turn.activeStart != null
        const measuredCount = timedPrompts + Number(active)
        const complete = measuredCount === turn.promptCount
        const label = complete ? say('Total', 'Gesamt') : say('Recorded', 'Erfasst')
        const value = active ? h(Stopwatch, { base: totalMs, start: turn.activeStart }) : duration(totalMs) || '—'
        const title = say('Total prompt time, excluding gaps between prompts', 'Gesamte Promptzeit ohne Pausen zwischen den Prompts')
        return h('span', { class: 'fr-total', title }, [
          !compact && icon('timer'), !compact && label + ' ', value,
          compact && !complete && measuredCount ? '*' : null,
          !compact && !complete ? ' (' + measuredCount + '/' + turn.promptCount + ')' : null,
        ])
      }

      function folder(group) {
        const latest = group[0]
        const id = latest.threadId
        const state = states.value.get(id)
        const open = openFolders.value.has(id)
        const toggleFolder = () => {
          if (open) openFolders.value.delete(id)
          else {
            openFolders.value.add(id)
            focus.value = latest.id
            openId.value = null
            preview.value = null
          }
        }
        return box('folder', [
          button('folder-head', [
            icon(open ? 'folder-open' : 'folder'),
            box('summary', [
              box('name', [h('span', latest.title), h('small', String(group.length))]),
              box('meta', [
                latest.parentId && h('span', { class: 'fr-files' }, [icon('network'), 'Subagent']),
                h('span', { title: latest.projectPath }, projectLabel(latest.projectPath)),
                '·', h('span', agentName(latest.agent)), '·', chatTime(latest, true),
              ]),
            ]),
            h('span', { class: 'fr-badge', 'data-chat': state, title: chatStates[state][german ? 2 : 1] },
              [h('i'), chatStates[state][0]]),
          ], toggleFolder, { 'aria-expanded': open, title: latest.title }),
          open && box('children-list', group.map(row)),
        ], { key: id })
      }

      function timeline() {
        const rows = folders.value.slice(0, limit.value).map(folder)
        if (folders.value.length > limit.value) rows.push(button('more', say('Show more chats', 'Weitere Chats anzeigen'), () => { limit.value += 80 }))
        return box('timeline', [
          box('head', [
            selecting.value && h('input', { type: 'checkbox', 'aria-label': say('Select all matching turns', 'Alle Treffer auswählen'),
              checked: picked.value.length === shown.value.length, indeterminate: !!picked.value.length && picked.value.length !== shown.value.length,
              onChange: e => { preview.value = null; selected.value = new Set(e.target.checked ? shown.value.map(t => t.id) : []) } }),
            picked.value.length ? picked.value.length + say(' selected', ' ausgewählt') : 'Chats',
            h('span', { class: 'fr-muted' }, picked.value.length ? say('of ', 'von ') + shown.value.length : String(folders.value.length)),
            button('quiet', selecting.value ? say('Cancel', 'Abbrechen') : say('Select', 'Auswählen'), () => {
              selecting.value = !selecting.value
              selected.value.clear()
            }, { 'aria-pressed': selecting.value }),
          ]),
          box('scroll', rows, { ref: list }),
        ])
      }

      function fileRow(t, path) {
        const count = chatCount(t, path)
        const patches = t.patches.get(path)
        const open = diffPath.value === path
        const history = () => {
          const childrenVisible = showChildren.value
          reset()
          showChildren.value = childrenVisible
          project.value = t.projectPath
          file.value = path
          expanded.value = false
        }
        const label = say('Show edits in this project · ', 'Änderungen in diesem Projekt zeigen · ') + path
        const { added, removed } = countLines(patches)
        return box('change', [
          box('file', [
            button('path', [icon(patches ? (open ? 'chevron-down' : 'chevron-right') : 'file-code'), h('span', path)],
              patches ? () => { diffPath.value = open ? '' : path } : history,
              { title: patches ? say('Toggle recorded diff for ', 'Gespeicherten Diff ein- oder ausblenden für ') + path : label, 'aria-expanded': patches ? open : null }),
            added || removed ? h('span', { class: 'fr-delta', title: say('Recorded lines', 'Erfasste Zeilen') }, [
              h('b', '+' + added), ' −' + removed,
            ]) : null,
            button('link', [count ? count + say(' chats', ' Chats') : null, icon('history')], history, { title: label, 'aria-label': label }),
          ]),
          open && diffLines(patches),
          h(Review, { turn: t, path }),
        ], { key: path })
      }

      function comment(t, user) {
        const text = user ? t.request : t.answer
        const pictures = user ? t.requestPictures : t.answerPictures
        if (!text && !pictures.length && user) return null
        const base = t.worktree || t.projectPath || null
        const Markdown = mango.ui.components.Markdown
        const author = user ? (t.parentId ? say('Parent agent', 'Hauptagent') : say('You', 'Du')) : agentName(t.agent)
        return box('comment', [
          box('avatar', [icon(user ? 'user' : 'bot')]),
          box('bubble', [
            box('byline', [
              h('strong', author),
              !user && h('span', turnTime(t)),
            ]),
            box('body', [
              text ? (Markdown ? h(Markdown, { text, base }) : box('plain', text))
                : !pictures.length && say('No response text recorded.', 'Kein Antworttext gespeichert.'),
              pictures.length ? box('gallery', pictures.map(pic =>
                h(Picture, { key: pic.path || pic.name, picture: pic, base }))) : null,
            ]),
          ]),
        ], { 'data-author': user ? 'user' : 'agent' })
      }

      const pictures = computed(() => comparisonPictures(conversation.value))
      function tree(t) {
        const rows = agentTree(turns.value, t.threadId)
        if (rows.length === 1) return box('muted', say('No subagents in this chat.', 'Keine Subagenten in diesem Chat.'))
        return box('tree', rows.map(({ turn, depth, origin }) => box('branch', [
          button('link', [icon(depth ? 'corner-down-right' : 'messages-square'), turn.title],
            () => jump(turn.threadId), { 'aria-current': t.threadId === turn.threadId }),
          origin && button('quiet', promptLabel(origin), () => jump(origin.threadId, origin.id),
            { title: say('Show parent prompt', 'Hauptprompt anzeigen') }),
          tag(turn),
        ], { style: { marginLeft: Math.min(depth, 5) * 12 + 'px' } })))
      }

      function discussion(t) {
        const files = view.value === 'files' && t.files.length > 0
        const modes = { replay: 'Replay', compare: say('Compare images', 'Bildvergleich'), labels: say('Chat labels', 'Chat-Labels') }
        if (showChildren.value) modes.tree = say('Agent tree', 'Agentenbaum')
        const mode = Object.hasOwn(modes, view.value) ? view.value : ''
        return box('letter', [
          box('tabs', [
            button('tab', [icon('messages-square'), say('Conversation', 'Diskussion')],
              () => { view.value = '' }, { 'aria-pressed': !files && !mode }),
            t.files.length ? button('tab', [icon('files'), say('Files changed', 'Geänderte Dateien'), h('b', t.files.length)],
              () => { view.value = 'files' }, { 'aria-pressed': files }) : null,
            h('select', { class: 'fr-mode', 'aria-label': say('More views', 'Weitere Ansichten'), value: mode,
              onChange: e => { view.value = e.target.value } }, [
              h('option', { value: '' }, say('More', 'Mehr')),
              ...Object.entries(modes).map(([v, label]) => h('option', { value: v }, label)),
            ]),
          ]),
          mode === 'replay' ? h(Replay, { turn: t })
          : mode === 'compare' ? h(Compare, { pictures: pictures.value })
          : mode === 'labels' ? h(LabelEditor, { id: t.threadId })
          : mode === 'tree' ? tree(t)
          : files ? t.files.map(path => fileRow(t, path)) : [
            t.errors.map(error => box('error', error)),
            comment(t, true),
            comment(t, false),
            t.tools.length ? h('details', [
              h('summary', say('Tool calls · ', 'Werkzeugaufrufe · ') + t.tools.length),
              t.tools.map(tool => box('tool', [
                h('strong', tool.tool), h('code', tool.target), h('span', tool.status),
              ], { 'data-status': tool.status })),
            ]) : null,
          ],
        ])
      }

      function envelope(t) {
        const open = (openId.value ?? current.value.id) === t.id
        const text = t.request || t.requestPictures[0]?.name || t.answer || t.answerPictures[0]?.name || say('No text', 'Kein Text')
        return box('message', [
          button('envelope', [
            icon(open ? 'chevron-down' : 'chevron-right'),
            h('strong', promptLabel(t)),
            (t.requestPictures.length || t.answerPictures.length) ? icon('paperclip') : null,
            open ? tag(t) : h('span', { class: 'fr-snippet' }, text.slice(0, 180)),
            h('time', { title: t.time ? timestamps.format(t.time) : '' }, t.time ? dateTime(t.time) : '—'),
          ], () => {
            openId.value = open ? '' : t.id
            if (!open) revealTurn()
          }, { 'aria-expanded': open }),
          open && discussion(t),
        ], { key: t.id })
      }

      const statsOpen = ref(false)
      const analytics = computed(() => chatAnalytics(conversation.value, readings.value.get(current.value?.threadId)))
      const number = new Intl.NumberFormat(locale)
      const usd = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', maximumFractionDigits: 4 })
      const price = value => value == null ? '—' : value > 0 && value < 0.0001 ? '<' + usd.format(0.0001) : usd.format(value)
      const countText = value => value == null ? '—' : number.format(value)
      const coverage = (count, total) => say('Reported for ', 'Gemeldet für ') + count + '/' + total + say(' turns', ' Runden')
      const metric = (label, value, hint) => box('figure', [h('span', label), h('strong', value)], { title: hint })

      function overview(t) {
        const a = analytics.value
        const n = a.rows.length
        const partial = reported => reported > 0 && reported < n
        const incomplete = partial(a.tokenReports) || partial(a.costReports) || a.patches > 0 && a.patches < a.edits
        const childrenCount = showChildren.value ? children.value.filter(c => c.parentId === t.threadId).length : 0
        const lineHint = say('Recorded diffs for ', 'Gespeicherte Diffs für ') + a.patches + '/' + a.edits +
          say(' edits, including repeated changes', ' Änderungen, einschließlich wiederholter Bearbeitungen')
        const summary = [
          metric('Tokens', countText(a.tokens) + (partial(a.tokenReports) ? '*' : ''), coverage(a.tokenReports, n)),
          metric(say('Cost', 'Kosten'), price(a.costUsd) + (partial(a.costReports) ? '*' : ''), coverage(a.costReports, n)),
          metric(say('Files', 'Dateien'), countText(a.files), say('Distinct edited paths', 'Verschiedene bearbeitete Pfade')),
          metric(say('Lines', 'Zeilen'), a.edits && !a.patches ? '—' : h('span', { class: 'fr-delta' }, [
            h('b', '+' + number.format(a.added)), ' −' + number.format(a.removed), a.patches < a.edits ? '*' : '',
          ]), lineHint),
        ]
        return box('analytics', [
          box('figures', summary),
          box('stat-foot', [
            h('span', { class: a.failed ? 'fr-failed' : '' }, [
              icon('circle-alert'), a.failed + say(' failed', ' fehlgeschlagen'),
            ]),
            childrenCount ? h('span', [icon('network'), childrenCount + (childrenCount === 1 ? ' Subagent' : say(' subagents', ' Subagenten'))]) : null,
            incomplete && h('span', say('* Partial', '* Teilwerte')),
          ]),
          breakdown(a, lineHint),
        ])
      }

      function breakdown(a, lineHint) {
        const n = a.rows.length
        const labels = ['Prompt', say('Time', 'Dauer'), 'Tokens', say('Cost', 'Kosten'), say('Files', 'Dateien')]
        return box('breakdown', [
          box('report', [
            a.tokenReports ? number.format(a.input) + say(' input · ', ' Eingabe · ') + number.format(a.output) + say(' output', ' Ausgabe') : say('No token data', 'Keine Tokendaten'),
            ' · ' + a.toolErrors + say(' tool errors', ' Werkzeugfehler'),
            h('div', 'Tokens · ' + coverage(a.tokenReports, n)),
            h('div', say('Cost', 'Kosten') + ' · ' + coverage(a.costReports, n)),
            a.edits ? h('div', lineHint) : null,
          ]),
          box('table', [h('table', [
            h('thead', [h('tr', labels.map(label => h('th', { scope: 'col' }, label)))]),
            h('tbody', a.rows.map(({ turn, tokens, costUsd }) => h('tr', { key: turn.id }, [
              h('td', [button('jump', [icon(statuses[turn.status][1]), promptLabel(turn)], () => {
                openId.value = turn.id
                view.value = ''
                statsOpen.value = false
                revealTurn()
              }, { title: statusName(turn.status) + ' · ' + (turn.request || turn.title).slice(0, 100) })]),
              h('td', [turnTime(turn)]), h('td', countText(tokens)),
              h('td', price(costUsd)), h('td', String(turn.files.length)),
            ]))),
          ])]),
        ])
      }

      function inspector(t) {
        const back = button('link fr-back', [icon('arrow-left'), say('Timeline', 'Verlauf')], () => {
          expanded.value = false
          preview.value = null
        })
        if (preview.value !== null) return box('inspector', [
          box('head', [
            button('link', [icon('arrow-left'), say('Back', 'Zurück')], closePreview),
            say('Handoff preview', 'Vorschau'),
            button('primary', [icon('copy'), say('Copy Markdown', 'Markdown kopieren')], copy, { disabled: !preview.value.trim() }),
          ]),
          box('note', say('Edit the draft to remove sensitive text. Only this draft will be copied.', 'Entferne vertrauliche Inhalte direkt im Entwurf. Nur dieser Text wird kopiert.')),
          h('textarea', {
            class: 'fr-preview', spellcheck: false, 'aria-label': say('Markdown preview', 'Markdown-Vorschau'),
            value: preview.value, onInput: event => { preview.value = event.target.value },
          }),
        ])
        return box('inspector', [
          box('head', [
            back,
            t.promptCount + (t.promptCount === 1 ? ' Prompt' : ' Prompts'),
            chatTime(t),
            button('quiet fr-stat-toggle', [icon('chart-no-axes-column'), h('span', say('Statistics', 'Statistiken'))],
              () => {
                statsOpen.value = !statsOpen.value
                if (statsOpen.value) detail.value.scrollTop = 0
                else revealTurn()
              }, { 'aria-expanded': statsOpen.value, 'aria-label': say('Statistics', 'Statistiken'), title: say('Statistics', 'Statistiken') }),
            button('btn fr-open', [h('span', say('Open chat', 'Chat öffnen')), icon('arrow-up-right')],
              () => showChat(t.threadId), { 'aria-label': say('Open chat', 'Chat öffnen'), title: say('Open chat', 'Chat öffnen') }),
          ]),
          box('detail', [
            h('h2', t.title),
            labelsFor(t.threadId).length ? box('actions fr-tags', labelsFor(t.threadId).map(l =>
              button('chip', [dot(l.color), h('span', l.text)], () => { labelFilter.value = l.text },
                { title: say('Filter by label', 'Nach Label filtern') }))) : null,
            box('meta', [
              h('span', { title: t.projectPath }, [icon('folder'), projectLabel(t.projectPath)]),
              threads.value.get(t.threadId)?.owner && h('span', [icon('app-window'), say('Other window', 'Anderes Fenster')]),
              t.branch && h('span', { title: t.worktree || t.branch }, [icon('git-branch'), t.branch]),
              t.model && h('span', [icon('bot'), t.model]),
              t.parentId && threads.value.has(t.parentId) && button('link', [
                icon('network'), say('Parent chat', 'Hauptchat'),
              ], () => showChat(t.parentId)),
            ]),
            statsOpen.value && overview(t),
            box('mail', conversation.value.map(envelope)),
          ], { key: t.threadId, ref: detail }),
        ])
      }

      function activeFilters() {
        const chips = []
        const chip = (label, clear) => {
          const hint = say('Remove filter · ', 'Filter entfernen · ') + label
          chips.push(button('chip', [h('span', label), icon('x')], clear, { title: hint, 'aria-label': hint }))
        }
        for (const key of included.value) chip(chatStates[key][0], () => setStates(included.value.filter(k => k !== key)))
        if (labelFilter.value) chip(labelFilter.value, () => { labelFilter.value = '' })
        if (reviewFilter.value) chip(reviewStates[reviewFilter.value], () => { reviewFilter.value = '' })
        if (project.value) chip(projectLabel(project.value), () => { project.value = '' })
        if (agent.value) chip(agentName(agent.value), () => { agent.value = '' })
        if (status.value) chip(say('Turn · ', 'Runde · ') + statusName(status.value), () => { status.value = '' })
        if (file.value) chip(file.value, () => { file.value = '' })
        if (edits.value) chip(say('Edits', 'Änderungen'), () => { edits.value = false })
        if (overlap.value) chip(say('Shared files', 'Gemeinsame Dateien'), () => { overlap.value = false })
        if (showChildren.value) chip(say('Subagents', 'Subagenten'), () => { showChildren.value = false })
        if (slice.value) chip(intervalLabel(slice.value), () => { slice.value = null })
        if (!chips.length) return null
        if (chips.length > 1) chips.push(button('link', say('Reset', 'Zurücksetzen'), reset))
        return box('active-filters', chips)
      }

      const grouping = ref('projectPath')
      const grouped = computed(() => dashboardRows(shown.value, grouping.value, readings.value))
      function dashboard() {
        const byProject = grouping.value === 'projectPath'
        const rows = grouped.value
        const options = { projectPath: say('Project', 'Projekt'), agent: say('Agent', 'Agent') }
        const headers = [options[grouping.value], 'Chats', say('Turns', 'Runden'), say('Time', 'Dauer'), 'Tokens',
          say('Cost', 'Kosten'), say('Lines', 'Zeilen'), say('Failed', 'Fehler'), say('Tool errors', 'Toolfehler')]
        const openGroup = key => {
          if (byProject) project.value = key
          else agent.value = key
          panel.value = ''
        }
        return h('details', { class: 'fr-dashboard' }, [
          h('summary', say('Statistics dashboard', 'Statistik-Dashboard')),
          box('actions', [
            h('select', { value: grouping.value, 'aria-label': say('Group by', 'Gruppieren nach'),
              onChange: e => { grouping.value = e.target.value } },
            Object.entries(options).map(([v, name]) => h('option', { value: v }, name))),
            h('span', say('Matching turns · * partial data', 'Passende Runden · * Teilwerte')),
          ]),
          box('table', [h('table', [
            h('thead', [h('tr', headers.map(text => h('th', { scope: 'col' }, text)))]),
            h('tbody', rows.map(r => h('tr', { key: r.key }, [
              h('td', [button('jump', byProject ? projectLabel(r.key) : agentName(r.key),
                () => openGroup(r.key), { title: r.key, disabled: !r.key })]),
              h('td', String(r.chats)), h('td', String(r.count)),
              h('td', (duration(r.duration) || '—') + (r.duration != null && r.partial ? '*' : '')),
              h('td', countText(r.tokens) + (r.tokenReports && r.tokenReports < r.count ? '*' : '')),
              h('td', price(r.costUsd) + (r.costReports && r.costReports < r.count ? '*' : '')),
              h('td', r.edits && !r.patches ? '—' : [h('span', { class: 'fr-delta' }, [
                h('b', '+' + r.added), ' −' + r.removed, r.patches < r.edits ? '*' : '',
              ])]),
              h('td', String(r.failed)), h('td', String(r.toolErrors)),
            ]))),
          ])]),
        ])
      }

      function activity() {
        const items = series.value
        const failed = items.filter(t => t.status === 'error').length
        const files = new Set(items.flatMap(t => t.files.map(f => JSON.stringify([t.projectPath, f]))))
        return box('overview', [
          box('stats', [
            box('metric', [h('b', items.length), say('Turns', 'Runden')]),
            box('metric', [h('b', files.size), say('Files edited', 'Dateien')]),
            box('metric', [h('b', String(failed)), say('Failed', 'Fehler')], { 'data-status': failed ? 'error' : null }),
          ]),
          chart(),
          mark.value ? box('mark', [
            button('btn', [icon('flag'), sinceLabel()], () => { period.value = 'Since mark' },
              { 'aria-pressed': period.value === 'Since mark', title: timestamps.format(mark.value) }),
            button('link', icon('x'), () => setMark(0), { title: say('Clear time mark', 'Zeitmarke entfernen'), 'aria-label': say('Clear time mark', 'Zeitmarke entfernen') }),
          ]) : button('btn', [icon('flag'), say('Mark now', 'Zeit markieren')], () => setMark(Date.now()),
            { title: say('Remember this time for your next review', 'Jetzt eine Zeitmarke für den nächsten Rückblick setzen') }),
        ])
      }

      const sinceLabel = () => say('Since ', 'Seit ') + (days.format(mark.value) === days.format(now.value) ? clock(mark.value) : dateTime(mark.value))
      function controls() {
        const togglePanel = (key, glyph, label) => button('btn fr-toggle', [icon(glyph), h('span', label)], () => {
          panel.value = panel.value === key ? '' : key
        }, { 'aria-expanded': panel.value === key, 'aria-label': label, title: label })
        const ranges = Object.keys(periods).map(p => h('option', { value: p },
          p === 'All' ? say('All time', 'Gesamt') : p === '7d' ? say('7 days', '7 Tage') : p))
        if (mark.value) ranges.push(h('option', { value: 'Since mark' }, sinceLabel()))
        const handoffLabel = say('Handoff', 'Übergabe')
        return box('controls', [
          box('top', [
            h('h1', [icon(recorderIcon), 'Flight Recorder']),
            box('search', [icon('search'), h('input', {
              type: 'search', placeholder: say('Search chats, text or files', 'Chats, Text oder Dateien suchen'),
              'aria-label': say('Search turns', 'Runden durchsuchen'),
              value: query.value, onInput: e => { query.value = e.target.value },
            })]),
            h('select', { class: 'fr-period', value: period.value, 'aria-label': say('Time range', 'Zeitraum'),
              onChange: e => { period.value = e.target.value } }, ranges),
            togglePanel('filters', 'sliders-horizontal', say('Filters', 'Filter')),
            togglePanel('activity', 'chart-column', say('Activity', 'Aktivität')),
            button(picked.value.length ? 'primary fr-handoff' : 'btn fr-handoff',
              [icon('clipboard-list'), h('span', handoffLabel), picked.value.length ? String(picked.value.length) : null],
              handoff, { disabled: !current.value || preview.value !== null, title: handoffLabel, 'aria-label': handoffLabel }),
          ]),
          panel.value === 'filters' ? [stateBar(), toolbar()] : activeFilters(),
          panel.value === 'activity' && [activity(), dashboard()],
        ], { onKeydown: e => {
          if (e.key === 'Escape' && panel.value && !e.target.matches('input,select')) {
            e.stopPropagation()
            panel.value = ''
          }
        } })
      }

      return () => {
        return box('root', [
          box('frame' + (expanded.value ? ' fr-expanded' : '') + (selecting.value ? ' fr-selecting' : ''), [
            controls(),
            current.value ? box('split', [timeline(), inspector(current.value)]) : box('empty', [
              icon(recorderIcon),
              h('h2', turns.value.length ? say('No matching turns', 'Keine passenden Runden') : say('No agent turns yet', 'Noch keine Agentenrunden')),
              turns.value.length ? button('btn', say('Show all turns', 'Alle Runden anzeigen'), () => { reset(); period.value = 'All' })
                : children.value.length && !showChildren.value
                  ? say('Enable “Show subagents” to see hidden chats.', 'Aktiviere „Subagenten anzeigen“, um ausgeblendete Chats zu sehen.')
                  : say('Run an agent in an open project to see its work here.', 'Starte einen Agenten in einem offenen Projekt, um seine Arbeit hier zu sehen.'),
            ]),
          ]),
        ])
      }
    },
  })
  const open = threadId => {
    if (!mango.workspace.activeProject()) {
      mango.ui.toast({ title: say('Open a project first', 'Öffne zuerst ein Projekt'), kind: 'warning' })
      return
    }
    if (typeof threadId === 'string') {
      clearTimeout(targetTimeout)
      target.value = threadId
      targetTimeout = setTimeout(() => {
        target.value = ''
        mango.ui.toast({ kind: 'warning', title: say('No recorded turns available for this chat', 'Für diesen Chat sind keine Runden verfügbar') })
      }, 5000)
    }
    mango.ui.tabs.open('timeline', { title: 'Flight Recorder', key: 'main' })
  }
  mango.ui.tabs.register({ id: 'timeline', icon: recorderIcon, header: 'none', restore: true, view: { component: Recorder } })
  mango.ui.navItems.register({
    id: 'timeline', title: 'Flight Recorder', icon: recorderIcon,
    active: () => mango.ui.tabs.active()?.viewId === 'timeline', run: open,
  })
  mango.commands.register({ id: 'mark', title: say('Flight Recorder: Mark now', 'Flight Recorder: Zeit markieren'), icon: 'flag', run: () => setMark(Date.now()) })
  mango.commands.register({ id: 'open', title: say('Open Flight Recorder', 'Flight Recorder öffnen'), icon: recorderIcon, keywords: 'timeline history handoff activity', run: open })
}

const styles = `
.fr-root { container-type:inline-size; height:100%; min-height:0; flex:1; min-width:0; color:var(--fg); background:var(--bg-canvas); font:13px/1.5 var(--font-ui); }
.fr-root * { box-sizing:border-box; }
.fr-frame,.fr-timeline,.fr-inspector { display:flex; flex-direction:column; height:100%; min-width:0; min-height:0; }
.fr-frame { overflow:auto; }
.fr-root :is(button,input,select,textarea) { font:inherit; color:inherit; background:none; border:none; margin:0; padding:0; }
.fr-root :is(button,select,summary,input[type=checkbox]) { cursor:pointer; }
.fr-root button:disabled { cursor:default; opacity:.5; }
.fr-root :focus-visible { outline:2px solid var(--focus-ring); outline-offset:-2px; }
.fr-root svg { width:15px; height:15px; flex:none; stroke-width:1.8; }
.fr-root :is(h1,h2,h3) { margin:0; font-weight:600; }
.fr-top,.fr-toolbar,.fr-overview,.fr-head,.fr-stats,.fr-search,.fr-row,.fr-entry,.fr-meta,.fr-file,.fr-tool,
.fr-root :is(h1,.fr-btn,.fr-link,.fr-primary,.fr-status,.fr-meta span) { display:flex; align-items:center; gap:8px; }
.fr-top,.fr-toolbar,.fr-overview { padding:13px 16px; flex-wrap:wrap; gap:6px; }
.fr-top h1 { margin-right:12px; font-size:17px; letter-spacing:-.4px; }
.fr-top h1 svg { width:21px; height:21px; color:var(--accent-ink); }
.fr-root :is(.fr-btn,.fr-link,.fr-primary,select,.fr-search,.fr-more) { border-radius:7px; padding:0 10px; height:31px; font-size:12px; font-weight:500; white-space:nowrap; justify-content:center; gap:6px; }
.fr-root :is(.fr-btn,select,.fr-search,.fr-more) { background:var(--bg-panel); border:1px solid var(--line); color:var(--fg-muted); }
.fr-root select { max-width:180px; }
.fr-root option { background:var(--bg-panel); color:var(--fg); }
.fr-root :is(.fr-btn,.fr-link,.fr-more,.fr-path,.fr-entry):enabled:hover { background:var(--bg-hover); color:var(--fg); }
.fr-root .fr-primary { background:var(--accent); color:var(--accent-fg); font-weight:600; }
.fr-root .fr-primary:enabled:hover { background:var(--accent-strong); }
.fr-root .fr-btn[aria-pressed=true],.fr-root .fr-entry[aria-current=true] { background:var(--accent-soft); border-color:var(--accent-line); }
.fr-root .fr-link,.fr-files { color:var(--accent-ink); }
.fr-overview { padding-block:8px 14px; gap:32px; }
.fr-stats { gap:28px; }
.fr-metric { display:grid; gap:1px; font-size:12px; color:var(--fg-subtle); }
.fr-metric b { font-size:24px; font-weight:550; color:var(--fg); line-height:1.2; letter-spacing:-.7px; }
.fr-metric[data-status=error] b,.fr-tool[data-status=error] { color:var(--ripe-error-fg); }
.fr-chart { flex:1; min-width:200px; }
.fr-bars { display:flex; height:38px; align-items:stretch; }
.fr-root .fr-bin { flex:1; display:flex; align-items:flex-end; padding:0 1.5px; }
.fr-bin span { width:100%; background:linear-gradient(to bottom,var(--ripe-error) var(--failed),var(--accent) var(--failed)); border-radius:3px 3px 1px 1px; }
.fr-bin:disabled span { background:var(--line-strong); }
.fr-bin:enabled:hover,.fr-bin[aria-pressed=true] { background:var(--accent-soft); }
.fr-bin[aria-pressed=true] span { outline:1px solid var(--fg); }
.fr-axis { display:flex; justify-content:space-between; color:var(--fg-faint); font:10px var(--font-mono); margin-top:5px; }
.fr-controls { flex:none; border-bottom:1px solid var(--line); }
.fr-toolbar { gap:8px; padding-block:0 12px; }
.fr-top .fr-search { max-width:430px; margin-right:auto; }
.fr-root .fr-top .fr-btn,.fr-root .fr-quiet { background:transparent; color:var(--fg-muted); border:1px solid transparent; }
.fr-root .fr-quiet,.fr-root .fr-chip { display:inline-flex; align-items:center; gap:6px; border-radius:6px; padding:6px 9px; font-size:12px; font-weight:500; }
.fr-root .fr-quiet:hover,.fr-root .fr-top .fr-btn:hover { background:var(--bg-hover); color:var(--fg); }
.fr-root .fr-top .fr-btn[aria-expanded=true],.fr-root .fr-quiet[aria-expanded=true],.fr-root .fr-chip { background:var(--accent-soft); color:var(--accent-ink); }
.fr-root .fr-top .fr-handoff { border-color:var(--line-strong); }
.fr-active-filters { display:flex; flex-wrap:wrap; gap:6px; padding:0 16px 10px; align-items:center; }
.fr-root .fr-chip { font-size:11px; padding:5px 8px; max-width:100%; min-width:0; }
.fr-chip span { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.fr-active-filters svg { width:12px; height:12px; }
.fr-root .fr-chip:hover { background:var(--bg-hover); }
.fr-root .fr-period { max-width:160px; }
.fr-head .fr-quiet { margin-left:auto; }
.fr-root .fr-inspector .fr-stat-toggle + .fr-btn { margin-left:0; }
.fr-root .fr-stat-toggle[aria-expanded=true] { color:var(--accent-ink); background:var(--accent-soft); }
.fr-search { flex:1; min-width:182px; }
.fr-search input { width:100%; min-width:0; outline:none!important; font-weight:400; }
.fr-search:focus-within { border-color:var(--accent); }
.fr-search input::placeholder,.fr-search svg,.fr-muted,.fr-btn span { color:var(--fg-subtle); }
.fr-split { display:grid; grid-template-columns:minmax(320px,35%) minmax(0,1fr); min-height:260px; flex:1; overflow:hidden; }
.fr-timeline { border-right:1px solid var(--line); background:var(--bg-panel); }
.fr-head { font-size:12px; font-weight:550; min-height:49px; padding:8px 18px; border-bottom:1px solid var(--line-soft); flex-wrap:wrap; }
.fr-head :is(.fr-btn,.fr-primary) { margin-left:auto; }
.fr-root .fr-head .fr-back { display:none; }
.fr-scroll,.fr-detail { overflow:auto; min-height:0; scrollbar-width:thin; }
.fr-states { display:flex; flex-wrap:wrap; gap:5px; padding:0 20px 12px; }
.fr-root .fr-meter,.fr-badge { display:inline-flex; align-items:center; gap:6px; white-space:nowrap; font-size:12px; color:var(--fg-muted); }
.fr-root .fr-meter { border-radius:6px; background:var(--bg-panel); padding:6px 10px; }
.fr-root .fr-meter:hover { background:var(--bg-hover); }
.fr-root .fr-meter[aria-pressed=true] { background:var(--bg-active); color:var(--fg); box-shadow:inset 0 -2px var(--fr-tone,var(--accent)); }
.fr-root [data-chat=finished] { --fr-tone:var(--ripe-done-fg); }
.fr-root [data-chat=running] { --fr-tone:var(--ripe-running-fg); }
.fr-root [data-chat=waiting] { --fr-tone:var(--ripe-waiting-fg); }
.fr-root [data-chat=queued] { --fr-tone:var(--ripe-queued-fg); }
.fr-root [data-chat=error] { --fr-tone:var(--ripe-error-fg); }
.fr-root [data-chat=working] { --fr-tone:var(--fg-subtle); }
.fr-root [data-chat=done] { --fr-tone:var(--fg-muted); }
.fr-meter b { font-weight:650; font-variant-numeric:tabular-nums; color:var(--fr-tone,var(--fg)); }
.fr-root [data-chat] i { width:7px; height:7px; border-radius:50%; background:var(--fr-tone); }
.fr-root [data-chat=done] i { background:transparent; border:1px solid currentColor; }
.fr-badge { color:var(--fg-subtle); font-size:11px; }
.fr-badge:is([data-chat=waiting],[data-chat=error],[data-chat=running]) { color:var(--fr-tone); }
.fr-folder-head > svg { color:var(--fg-subtle); width:17px; height:17px; }
.fr-folder-head[aria-expanded=true] > svg { color:var(--accent-ink); }
.fr-name small { color:var(--fg-subtle); font-size:11px; font-weight:400; font-variant-numeric:tabular-nums; border-radius:5px; background:var(--bg-raised); padding:0 5px; }
.fr-children { display:flex; align-items:center; gap:7px; cursor:pointer; font-size:12px; color:var(--fg-muted); white-space:nowrap; }
.fr-folder { border-bottom:1px solid var(--line); }
.fr-root .fr-folder-head { display:flex; align-items:center; gap:9px; padding:13px 17px; width:100%; text-align:left; }
.fr-root .fr-folder-head:hover { background:var(--bg-hover); }
.fr-total { display:inline-flex; align-items:center; gap:5px; flex:none; white-space:nowrap; font-variant-numeric:tabular-nums; color:var(--fg-muted); }
.fr-folder-head .fr-meta { gap:6px; font-size:11px; }
.fr-children-list { border-left:1px solid var(--line-strong); margin-left:24px; background:var(--bg-canvas); }

.fr-entry[aria-current=true] .fr-name span { color:var(--accent-ink); }
.fr-entry .fr-name { flex-wrap:wrap; }
.fr-root input[type=checkbox] { width:14px; height:14px; flex:none; accent-color:var(--accent); appearance:auto; }
.fr-row { position:relative; }
.fr-selecting .fr-row .fr-entry { padding-left:42px; }
.fr-row input { position:absolute; left:18px; z-index:1; }
.fr-root .fr-entry { text-align:left; width:100%; min-width:0; padding:11px 15px 11px 18px; align-items:flex-start; gap:12px; }
.fr-entry[aria-current=true] { box-shadow:inset 3px 0 var(--accent); }
.fr-entry time,.fr-state { font:11px/19px var(--font-ui); font-variant-numeric:tabular-nums; color:var(--fg-subtle); }
.fr-state { display:grid; justify-items:end; gap:4px; }
.fr-status { font:500 11.5px var(--font-ui); color:var(--fg-subtle); white-space:nowrap; gap:5px!important; }
.fr-status[data-status=done] { color:var(--ripe-done-fg); }
.fr-status[data-status=error] { color:var(--ripe-error-fg); }
.fr-status[data-status=running],.fr-status[data-status=waiting] { color:var(--accent-ink); }
.fr-summary { min-width:0; flex:1; }
.fr-name,.fr-excerpt,.fr-summary .fr-meta,.fr-meta span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.fr-name { display:flex; align-items:center; gap:7px; font-weight:580; letter-spacing:-.1px; }
.fr-name span,.fr-snippet { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }

.fr-live { color:var(--ripe-running-fg); font-variant-numeric:tabular-nums; white-space:nowrap; }
.fr-analytics { container-type:inline-size; margin-top:17px; border:1px solid var(--line); border-radius:9px; font-variant-numeric:tabular-nums; }
.fr-figures { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); padding:12px 0; }
.fr-figure { padding:0 12px; font-size:11px; color:var(--fg-subtle); }
.fr-figure + .fr-figure { border-left:1px solid var(--line); }
.fr-figure strong { display:block; font-size:15px; line-height:1.55; font-weight:580; letter-spacing:-.3px; color:var(--fg); }
.fr-figure .fr-delta { font:inherit; white-space:normal; }
.fr-stat-foot,.fr-stat-foot > span { display:flex; flex-wrap:wrap; align-items:center; gap:5px 12px; }
.fr-stat-foot { border-top:1px solid var(--line-soft); padding:3px 6px 3px 12px; color:var(--fg-subtle); font-size:11px; }
.fr-stat-foot > span { gap:5px; }
.fr-stat-foot .fr-failed { color:var(--ripe-error-fg); }
.fr-stat-foot svg { width:13px; height:13px; }
.fr-breakdown { border-top:1px solid var(--line); font-size:12px; }
.fr-report { color:var(--fg-muted); padding:10px 12px; line-height:1.65; }
.fr-report div { color:var(--fg-subtle); font-size:11px; }
.fr-table { overflow:auto; max-height:270px; }
.fr-table table { width:100%; border-collapse:collapse; text-align:right; white-space:nowrap; }
.fr-table :is(td,th) { padding:7px 10px; border-top:1px solid var(--line-soft); }
.fr-table :is(td,th):first-child { text-align:left; }
.fr-table th { position:sticky; top:0; background:var(--bg-panel); color:var(--fg-muted); font-weight:550; }
.fr-root .fr-jump { display:inline-flex; align-items:center; gap:6px; color:var(--accent-ink); }
.fr-root .fr-jump:hover { text-decoration:underline; }
@container (max-width:455px) {
  .fr-figures { grid-template-columns:repeat(2,minmax(0,1fr)); row-gap:8px; }
  .fr-figure:nth-child(3) { border-left:none; }
}
.fr-mail { margin-top:22px; border-top:1px solid var(--line); }
.fr-message + .fr-message { border-top:1px solid var(--line); }
.fr-root .fr-envelope { display:flex; align-items:center; width:100%; gap:9px; padding:14px 4px; text-align:left; font-size:12px; }
.fr-root .fr-envelope:hover { background:var(--bg-hover); }
.fr-envelope strong { white-space:nowrap; font-weight:600; }
.fr-envelope[aria-expanded=true] strong,.fr-envelope[aria-expanded=true] > svg { color:var(--accent-ink); }
.fr-envelope time { margin-left:auto; color:var(--fg-subtle); font-size:11px; white-space:nowrap; }
.fr-snippet { color:var(--fg-subtle); }
.fr-letter { padding:6px 4px 22px; }
.fr-tabs,.fr-root .fr-tab,.fr-byline,.fr-caption,.fr-missing { display:flex; align-items:center; gap:7px; }
.fr-tabs { border-bottom:1px solid var(--line); margin:-8px 0 16px; flex-wrap:wrap; }
.fr-root .fr-tab { padding:9px 7px; color:var(--fg-muted); font-size:12px; }
.fr-root .fr-tab[aria-pressed=true] { color:var(--fg); box-shadow:inset 0 -2px var(--accent); font-weight:550; }
.fr-tab b { font-size:11px; background:var(--bg-active); border-radius:12px; padding:0 6px; }
.fr-comment { display:flex; align-items:flex-start; gap:12px; position:relative; }
.fr-comment + .fr-comment { padding-top:18px; }
.fr-comment[data-author=user]::before { content:""; position:absolute; left:15px; top:30px; bottom:-18px; border-left:2px solid var(--line); }
.fr-avatar { width:32px; height:32px; display:grid; place-items:center; border-radius:50%; background:var(--bg-raised); color:var(--fg-muted); }
.fr-comment[data-author=agent] .fr-avatar { background:var(--accent-soft); color:var(--accent-ink); }
.fr-bubble { flex:1; min-width:0; }
.fr-byline { font-size:12px; color:var(--fg-subtle); min-height:30px; }
.fr-byline strong { color:var(--fg); }
.fr-byline span,.fr-caption span,.fr-missing span { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.fr-body { padding:2px 0 4px; font-size:14px; line-height:1.65; }
.fr-plain { white-space:pre-wrap; }
.fr-body img { max-width:100%; }
.fr-body pre { overflow:auto; }
.fr-gallery { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr)); gap:10px; }
.fr-gallery:not(:first-child) { margin-top:12px; }
.fr-picture { min-width:0; }
.fr-root .fr-thumbnail { display:block; width:100%; border:1px solid var(--line); border-radius:7px; overflow:hidden; background:var(--bg-inset); }
.fr-root .fr-thumbnail:hover { border-color:var(--accent-line); }
.fr-thumbnail img { display:block; width:100%; max-height:285px; object-fit:contain; }
.fr-caption,.fr-missing { padding:7px 10px; font-size:11px; color:var(--fg-muted); background:var(--bg-panel); text-align:left; }
.fr-viewer { padding:0; border:1px solid var(--line); border-radius:10px; background:var(--bg-canvas); max-width:94vw; max-height:94vh; }
.fr-viewer::backdrop { background:rgb(0 0 0 / 75%); }
.fr-viewer img { display:block; max-width:92vw; max-height:84vh; object-fit:contain; }
@container (max-width:480px) {
  .fr-avatar,.fr-comment[data-author=user]::before { display:none; }
  .fr-body { padding:0; }
  .fr-root .fr-tab { font-size:11px; padding-inline:2px; }
}
@container (max-width:480px) {
  .fr-envelope .fr-status { display:none; }
  .fr-root .fr-envelope { padding:10px 8px; gap:5px; }
  .fr-letter { padding:6px 0 16px; }
}
.fr-meta,.fr-excerpt { color:var(--fg-subtle); font-size:12px; margin-top:4px; }
.fr-meta span { gap:5px!important; }
.fr-meta svg { height:13px; width:13px; }
.fr-root .fr-more { margin:12px auto; display:block; }
.fr-detail { padding:24px clamp(18px, 3cqw, 48px) 36px; width:100%; max-width:960px; margin-inline:auto; overflow-wrap:anywhere; user-select:text; }
.fr-detail h2,.fr-empty h2 { font-size:19px; line-height:1.35; letter-spacing:-.4px; }
.fr-detail .fr-meta { margin-top:9px; gap:8px 15px; flex-wrap:wrap; }
.fr-detail h3,.fr-detail summary { margin:22px 0 8px; font-size:12px; color:var(--fg-muted); font-weight:600; }
.fr-root .fr-file,.fr-tool { width:100%; font:12px/1.5 var(--font-mono); border-bottom:1px solid var(--line-soft); color:var(--fg-muted); text-align:left; padding:9px 5px; }
.fr-delta { color:var(--diff-del-fg); font:11px var(--font-mono); white-space:nowrap; }
.fr-delta b { color:var(--diff-add-fg); }
.fr-tool code { flex:1; min-width:0; overflow-wrap:anywhere; }
.fr-root .fr-file { padding:2px 0; gap:0; }
.fr-root .fr-path { display:flex; align-items:center; gap:7px; padding:8px 4px; flex:1; min-width:0; text-align:left; overflow-wrap:anywhere; border-radius:4px; }
.fr-root .fr-file .fr-link { font:500 11px var(--font-ui); }
.fr-root .fr-file .fr-link svg { color:inherit; }
.fr-diff { margin:4px 0; font:12px/1.65 var(--font-mono); white-space:pre-wrap; overflow-wrap:anywhere; tab-size:2; background:var(--bg-inset); }
.fr-line { padding:0 6px; }
.fr-line[data-kind=add] { color:var(--diff-add-fg); background:var(--diff-add-bg); }
.fr-line[data-kind=del],.fr-error { color:var(--diff-del-fg); background:var(--diff-del-bg); }
.fr-line[data-kind=hunk] { color:var(--fg-subtle); }
.fr-error { margin-top:14px; padding:10px; white-space:pre-wrap; }
.fr-file svg { color:var(--fg-subtle); }
.fr-note { margin:12px 18px; color:var(--fg-muted); }
.fr-root .fr-preview { flex:1; resize:none; padding:18px; font:12px/1.7 var(--font-mono); background:var(--bg-inset); }
.fr-empty { flex:1; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:12px; padding:24px; text-align:center; }
.fr-empty svg { width:32px; height:32px; color:var(--fg-subtle); }
.fr-mark { display:flex; align-items:center; gap:1px; }
.fr-root .fr-mark .fr-link { color:var(--fg-subtle); padding:0 5px; }
.fr-root .fr-target { max-width:100%; }
.fr-target span { overflow:hidden; text-overflow:ellipsis; }
.fr-summary .fr-meta { gap:7px; }
@container (max-width:865px) {
  .fr-top .fr-toggle span,.fr-top .fr-handoff span { display:none; }
  .fr-top h1 { margin-right:4px; font-size:15px; }
  .fr-top .fr-search { min-width:140px; }
}
@container (max-width:590px) {
  .fr-root .fr-top .fr-search { order:4; flex-basis:100%; max-width:none; }
  .fr-top h1 { margin-right:auto; }
  .fr-root .fr-top :is(.fr-btn,.fr-primary,.fr-period) { padding-inline:6px; }
  .fr-top .fr-period { max-width:84px; }
  .fr-expanded .fr-top .fr-search,.fr-stat-toggle span,.fr-open span { display:none; }
  .fr-overview .fr-chart { flex-basis:100%; order:3; }
}
@container (max-width:760px) {
  .fr-states { padding:4px 12px 9px; gap:4px; }
  .fr-root .fr-meter { font-size:11px; padding:5px 7px; }
  .fr-split { display:flex; }
  .fr-timeline,.fr-inspector { width:100%; }
  .fr-expanded .fr-timeline,.fr-frame:not(.fr-expanded) .fr-inspector { display:none; }
  .fr-root .fr-head .fr-back { display:flex; }
  .fr-top,.fr-toolbar,.fr-overview { padding:8px 12px; gap:6px; }
  .fr-root select { max-width:125px; }
  .fr-stats { gap:14px; margin-right:12px; }
  .fr-metric b { font-size:18px; }
  .fr-detail { padding:14px; }
}
@container (max-width:480px) {
  .fr-toolbar select { flex:1 1 28%; min-width:85px; padding:0 3px; }
  .fr-entry time { display:none; }
  .fr-stats { margin-right:auto; }
  .fr-root .fr-head { padding:7px 10px; gap:5px; }
  .fr-root .fr-head :is(.fr-btn,.fr-link,.fr-quiet) { padding-inline:5px; }
}
@container (max-width:365px) {
  .fr-root .fr-top h1 { font-size:13px; gap:4px; }
  .fr-root .fr-top .fr-period { max-width:67px; }
  .fr-root .fr-top { gap:3px; padding-inline:7px; }
  .fr-top h1 svg { width:16px; }
  .fr-folder-head .fr-meta { flex-wrap:wrap; }
}
.fr-root .fr-mode { margin-left:auto; width:fit-content; max-width:142px; height:28px; background:var(--bg-canvas); padding:0 6px; border-color:transparent; }
.fr-root .fr-mode:hover { border-color:var(--line); }
.fr-root .fr-mode:has(option:first-child:checked) { width:68px; }
.fr-actions,.fr-review,.fr-branch { display:flex; flex-wrap:wrap; align-items:center; gap:8px; }
.fr-editor,.fr-replay { display:grid; gap:14px; grid-template-columns:minmax(0,1fr); }
.fr-editor,.fr-stage,.fr-annotation { padding:14px; border:1px solid var(--line); border-radius:9px; background:var(--bg-panel); }
.fr-root .fr-input { padding:7px 10px; min-width:90px; width:100%; flex:1; border-radius:6px; border:1px solid var(--line); background:var(--bg-canvas); resize:vertical; }
.fr-editor input[type=color] { width:28px; height:28px; cursor:pointer; }
.fr-dot { display:inline-block; flex:none; width:10px; height:10px; border-radius:50%; }
.fr-root .fr-color { display:grid; place-items:center; width:24px; height:24px; border:1px solid transparent; border-radius:50%; }
.fr-root .fr-color[aria-pressed=true] { border-color:var(--fg-muted); }
.fr-tags { margin-top:8px; }
.fr-review { align-items:flex-start; margin:6px 0 16px; }
.fr-review select { height:26px; font-size:11px; }
.fr-review select[data-review=reviewed] { color:var(--diff-add-fg); }
.fr-review select[data-review=followup] { color:var(--diff-del-fg); }
.fr-review details { flex:1; min-width:125px; }
.fr-root .fr-review summary { font-size:12px; margin:4px 0; font-weight:500; }
.fr-review details[open] { flex-basis:100%; }
.fr-annotation { margin-block:8px; padding:6px 12px 10px; }
.fr-annotation .fr-actions { justify-content:space-between; color:var(--fg-subtle); font-size:11px; }
.fr-branch { padding-block:6px; border-bottom:1px solid var(--line-soft); }
.fr-root .fr-branch .fr-link { white-space:normal; height:auto; min-height:32px; text-align:left; }
.fr-branch [aria-current=true] { font-weight:650; background:var(--accent-soft); }
.fr-stage { min-height:105px; overflow:auto; max-height:330px; }
.fr-stage .fr-actions { margin-bottom:9px; color:var(--fg-muted); }
.fr-stage code { display:block; font-size:12px; margin-bottom:6px; white-space:pre-wrap; }
.fr-replay input { flex:1; min-width:48px; accent-color:var(--accent); }
.fr-steps { max-height:320px; overflow:auto; }
.fr-root .fr-step { display:flex; width:100%; gap:10px; padding:8px; text-align:left; align-items:center; border-radius:6px; font-size:12px; }
.fr-step strong { flex:none; max-width:42%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.fr-step span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--fg-muted); }
.fr-step small { min-width:20px; font-variant-numeric:tabular-nums; color:var(--fg-subtle); }
.fr-step:hover { background:var(--bg-hover); }
.fr-step[aria-current=true] { background:var(--accent-soft); color:var(--accent-ink); }
.fr-pickers { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
.fr-pickers label { font-size:12px; color:var(--fg-muted); }
.fr-root .fr-pickers select { display:block; margin-top:4px; max-width:100%; width:100%; }
.fr-compare { position:relative; height:clamp(200px,40vh,500px); overflow:hidden; background:var(--bg-inset); border-radius:6px; }
.fr-layer,.fr-compare input { position:absolute; inset:0; width:100%; height:100%; }
.fr-layer { display:grid; place-items:center; grid-template-columns:100%; grid-template-rows:100%; }
.fr-layer img { width:100%; height:100%; object-fit:contain; }
.fr-compare i { position:absolute; height:100%; width:2px; background:var(--accent); transform:translateX(-1px); }
.fr-compare svg { position:absolute; top:50%; left:50%; transform:translate(-50%,-50%); border-radius:50%; height:32px; width:32px; padding:6px; background:var(--accent); color:var(--accent-fg); }
.fr-compare input { opacity:0; cursor:ew-resize; }
.fr-compare:focus-within { outline:2px solid var(--focus-ring); }
.fr-dashboard { font-size:12px; color:var(--fg-muted); padding:0 16px 10px; }
.fr-dashboard summary { width:fit-content; font-weight:550; }
.fr-dashboard .fr-actions { padding:8px 0; }
.fr-dashboard .fr-table { max-height:min(28vh,245px); }
@container (max-width:480px) {
  .fr-root .fr-mode { max-width:110px; font-size:11px; }
  .fr-tabs { gap:3px; }
  .fr-root .fr-tab svg { display:none; }
}
`
