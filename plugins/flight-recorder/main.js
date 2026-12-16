/**
 * Flight Recorder reconstructs turns from Mango's open chat histories. Only filter preferences
 * and the optional time mark are stored. The exported helpers work without Vue or a running Mango instance.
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
export function linkedPictures(text, attachments = []) {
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
  while (root.parentId && byId.has(root.parentId) && !seen.has(root.id)) {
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
    const tools = []
    const files = new Set()
    const patches = new Map()
    for (const part of parts) {
      if (part?.type !== 'tool') continue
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
      time, elapsedMs, finishedAt: elapsedMs == null ? null : started + elapsedMs,
      status: turnStatus(message, index === messages.length - 1 ? thread.status : null),
      promptNumber: message.idle ? null : promptNumber,
      request: message.idle ? '' : request,
      answer,
      requestPictures: message.idle ? [] : [...attachments, ...linkedPictures(request, attachments)],
      answerPictures: [...images, ...linkedPictures(answer, [...attachments, ...images])],
      files: [...files], tools, patches, errors,
    })
    request = ''
    attachments = []
    askedAt = null
    promptNumber = null
  }
  // Compute once per chat, before search, time and status filters hide individual turns.
  const timing = { totalMs: timedPrompts ? totalMs : null, timedPrompts }
  for (const turn of result) {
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
  const timers = new Set()
  mango.onDispose(() => {
    for (const timer of timers) clearInterval(timer)
    timers.clear()
  })
  // Only mounted for the open prompt. Native dialogs keep focus and handle Escape.
  const Picture = defineComponent({
    props: ['picture', 'base'],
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

  const Recorder = defineComponent({
    name: 'FlightRecorder',
    setup() {
      const now = ref(Date.now())
      let timer
      onMounted(() => {
        timer = setInterval(() => { now.value = Date.now() }, 30000)
        timers.add(timer)
      })
      onUnmounted(() => {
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
      const filesView = ref(false)
      const selected = ref(new Set())
      const preview = ref(null)
      const expanded = ref(false)
      const limit = ref(80)
      const list = ref(null)

      // A token streamed into one chat should not reparse all the other histories.
      const threads = computed(() => new Map(mango.chat.list().map(thread => [thread.id, thread])))
      const cache = new WeakMap()
      const children = computed(() => [...threads.value.values()].filter(t => t.parentId && !t.archived && t.messages?.some(m => m.role === 'agent')))
      const turns = computed(() => {
        const all = []
        for (const thread of threads.value.values()) {
          if (thread.parentId && !showChildren.value) continue
          if (!cache.has(thread)) cache.set(thread, computed(() => threadTurns(thread, threads.value)))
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
      }))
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
      watch(() => activeTurn.value?.id, () => { diffPath.value = ''; filesView.value = false })
      const picked = computed(() => shown.value.filter(t => selected.value.has(t.id)))
      const filtered = computed(() => included.value.length || file.value || query.value || project.value || agent.value || status.value || edits.value || overlap.value || slice.value)
      watch(showChildren, visible => {
        preview.value = null
        selected.value.clear()
        if (!shown.value.some(t => t.id === focus.value)) {
          focus.value = ''
          expanded.value = false
        }
        if (!visible) {
          if (!agents.value.includes(agent.value)) agent.value = ''
          if (!projects.value.includes(project.value)) project.value = ''
        }
      })
      watch([included, period, file, query, project, agent, status, edits], () => { overlap.value = false })
      watch([included, period, file, query, project, agent, status, edits, overlap], () => { slice.value = null })
      watch([included, period, file, query, project, agent, status, edits, overlap, slice], () => {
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
      const reset = () => {
        if (included.value.length) setStates([])
        file.value = query.value = project.value = agent.value = status.value = ''
        edits.value = overlap.value = false
        slice.value = null
      }
      const choose = turn => {
        preview.value = null
        focus.value = turn.id
        openId.value = null
        expanded.value = true
        revealTurn()
      }
      const toggle = id => {
        preview.value = null
        if (selected.value.has(id)) selected.value.delete(id)
        else selected.value.add(id)
      }
      const handoff = () => {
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
          box('search', [icon('search'), h('input', {
            type: 'search', placeholder: say('Search chats, text or files', 'Chats, Text oder Dateien suchen'), 'aria-label': say('Search turns', 'Runden durchsuchen'),
            value: query.value, onInput: e => { query.value = e.target.value },
          })]),
          dropdown(say('All projects', 'Alle Projekte'), project, projects.value, projectLabel),
          dropdown(say('All agents', 'Alle Agenten'), agent, agents.value, agentName),
          dropdown(say('All turn outcomes', 'Alle Rundenergebnisse'), status, Object.keys(statuses), statusName),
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
          h('input', { type: 'checkbox',
            'aria-label': say('Include in handoff · ', 'Zur Übergabe hinzufügen · ') + t.title + ' · ' + label,
            checked: selected.value.has(t.id), onChange: () => toggle(t.id) }),
          button('entry', [
            box('summary', [
              box('name', [h('span', label), h('time', { title: t.time ? timestamps.format(t.time) : '' }, t.time ? dateTime(t.time) : '—')]),
              box('excerpt', (t.request || t.requestPictures[0]?.name || t.answer || t.answerPictures[0]?.name || say('No text', 'Kein Text')).slice(0, 250)),
            ]),
            box('state', [tag(t), duration(t.elapsedMs)]),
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
        const complete = timedPrompts === turn.promptCount
        const label = complete ? say('Total', 'Gesamt') : say('Recorded', 'Erfasst')
        const value = totalMs == null ? '—' : duration(totalMs)
        const title = say(
          'Recorded time for ' + timedPrompts + ' of ' + turn.promptCount + ' prompts, excluding gaps between prompts',
          'Gemessene Laufzeit für ' + timedPrompts + ' von ' + turn.promptCount + ' Prompts, ohne Pausen zwischen den Prompts',
        )
        return h('span', { class: 'fr-total', title, 'aria-label': title + ' · ' + value }, [
          icon('timer'), compact ? value + (complete || totalMs == null ? '' : '*') : label + ' ' + value,
          !compact && !complete ? ' (' + timedPrompts + '/' + turn.promptCount + ')' : null,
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
            icon(open ? 'chevron-down' : 'chevron-right'),
            icon(open ? 'folder-open' : 'folder'),
            box('summary', [
              box('name', latest.title),
              box('meta', [
                latest.parentId && h('span', { class: 'fr-files' }, [icon('network'), 'Subagent']),
                h('span', { title: latest.projectPath }, projectLabel(latest.projectPath)),
                '·', h('span', agentName(latest.agent)), chatTime(latest, true),
              ]),
            ]),
            h('span', { class: 'fr-badge', 'data-chat': state, title: chatStates[state][german ? 2 : 1] },
              [h('i'), chatStates[state][0]]),
            h('span', { class: 'fr-count' }, String(group.length)),
          ], toggleFolder, { 'aria-expanded': open, title: latest.title }),
          open && box('children-list', group.map(row)),
        ], { key: id })
      }

      function timeline() {
        const rows = folders.value.slice(0, limit.value).map(folder)
        if (folders.value.length > limit.value) rows.push(button('more', say('Show more chats', 'Weitere Chats anzeigen'), () => { limit.value += 80 }))
        return box('timeline', [
          box('head', [
            h('input', { type: 'checkbox', 'aria-label': say('Select all matching turns', 'Alle Treffer auswählen'),
              checked: picked.value.length === shown.value.length, indeterminate: !!picked.value.length && picked.value.length !== shown.value.length,
              onChange: e => { preview.value = null; selected.value = new Set(e.target.checked ? shown.value.map(t => t.id) : []) } }),
            picked.value.length ? picked.value.length + say(' selected', ' ausgewählt') : 'Chats',
            h('span', { class: 'fr-muted' }, picked.value.length ? say('of ', 'von ') + shown.value.length : String(folders.value.length)),
            slice.value && button('link', [intervalLabel(slice.value), icon('x')], () => { slice.value = null },
              { 'aria-label': say('Clear time interval', 'Zeitabschnitt entfernen') + ' · ' + intervalLabel(slice.value) }),
          ]),
          box('scroll', rows, { ref: list }),
        ])
      }

      function fileRow(t, path) {
        const count = chatCount(t, path)
        const patches = t.patches.get(path)
        const open = diffPath.value === path
        const history = () => {
          reset()
          project.value = t.projectPath
          file.value = path
          expanded.value = false
        }
        const label = say('Show edits in this project · ', 'Änderungen in diesem Projekt zeigen · ') + path
        const lines = open ? recordedDiff(patches, 200, locale) : []
        let added = 0
        let removed = 0
        for (const patch of patches || []) {
          for (const line of patch) {
            if (line?.kind === 'add') added++
            if (line?.kind === 'del') removed++
          }
        }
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
          open && box('diff', lines.length ? lines.map(line =>
            box('line', [(line.kind === 'add' ? '+ ' : line.kind === 'del' ? '− ' : '  ') + line.text], { 'data-kind': line.kind }))
            : say('No recorded diff lines.', 'Kein Diff gespeichert.')),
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
              h('span', user ? say('opened this request', t.parentId ? 'hat diesen Auftrag erstellt' : 'hast diesen Auftrag erstellt') : say('replied', 'hat geantwortet')),
              !user && duration(t.elapsedMs),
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

      function discussion(t) {
        const files = filesView.value && t.files.length > 0
        return box('letter', [
          box('tabs', [
            button('tab', [icon('messages-square'), say('Conversation', 'Diskussion')],
              () => { filesView.value = false }, { 'aria-pressed': !files }),
            t.files.length ? button('tab', [icon('files'), say('Files changed', 'Geänderte Dateien'), h('b', t.files.length)],
              () => { filesView.value = true }, { 'aria-pressed': files }) : null,
          ]),
          files ? t.files.map(path => fileRow(t, path)) : [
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
            back, icon('messages-square'),
            t.promptCount + (t.promptCount === 1 ? ' Prompt' : ' Prompts'),
            chatTime(t),
            button('btn', [say('Open chat', 'Chat öffnen'), icon('arrow-up-right')], () => mango.chat.show(t.threadId)),
          ]),
          box('detail', [
            h('h2', t.title),
            box('meta', [
              h('span', { title: t.projectPath }, [icon('folder'), projectLabel(t.projectPath)]),
              t.branch && h('span', { title: t.worktree || t.branch }, [icon('git-branch'), t.branch]),
              h('span', [icon('bot'), agentName(t.agent)]), t.model,
              t.parentId && threads.value.has(t.parentId) && button('link', [
                icon('network'), say('Parent chat', 'Hauptchat'),
              ], () => mango.chat.show(t.parentId)),
            ]),
            box('mail', conversation.value.map(envelope)),
          ], { key: t.threadId, ref: detail }),
        ])
      }

      return () => {
        const items = series.value
        const failed = items.filter(t => t.status === 'error').length
        const files = new Set(items.flatMap(t => t.files.map(f => JSON.stringify([t.projectPath, f]))))
        return box('root', [
          box('frame' + (expanded.value ? ' fr-expanded' : ''), [
            box('top', [
              h('h1', [icon('history'), 'Flight Recorder']),
              mark.value
                ? box('mark', [
                  button('btn', [icon('flag'), say('Since ', 'Seit ') + (days.format(mark.value) === days.format(now.value) ? clock(mark.value) : dateTime(mark.value))], () => { period.value = 'Since mark' },
                    { 'aria-pressed': period.value === 'Since mark', title: say('Include work in progress or completed since ', 'Laufende und abgeschlossene Arbeit seit ') + timestamps.format(mark.value) }),
                  button('link', icon('x'), () => setMark(0), { title: say('Clear time mark', 'Zeitmarke entfernen'), 'aria-label': say('Clear time mark', 'Zeitmarke entfernen') }),
                ])
                : button('btn', [icon('flag'), say('Mark now', 'Zeit markieren')], () => setMark(Date.now()), { title: say('Remember this time for your next review', 'Jetzt eine Zeitmarke für den nächsten Rückblick setzen') }),
              box('ranges', Object.keys(periods).map(p => button('range', p === 'All' ? say('All', 'Alle') : p === '7d' ? say('7d', '7T') : p, () => { period.value = p },
                { 'aria-pressed': period.value === p }))),
              button('primary', [icon('clipboard-list'), say('Handoff', 'Übergabe') + (picked.value.length ? ' (' + picked.value.length + ')' : '')],
                handoff, { disabled: !current.value || preview.value !== null, title: say('Preview Markdown for selected turns or the open turn', 'Vorschau der ausgewählten oder geöffneten Runde als Markdown') }),
            ]),
            box('overview', [
              box('stats', [
                box('metric', [h('b', items.length), say('Turns', 'Runden')]),
                box('metric', [h('b', files.size), say('Files edited', 'Dateien')]),
                box('metric', [h('b', String(failed)), say('Failed', 'Fehler')], { 'data-status': failed ? 'error' : null }),
              ]),
              chart(),
            ]),
            stateBar(),
            toolbar(),
            current.value ? box('split', [timeline(), inspector(current.value)]) : box('empty', [
              icon('history'),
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
  const open = () => {
    if (!mango.workspace.activeProject()) {
      mango.ui.toast({ title: say('Open a project first', 'Öffne zuerst ein Projekt'), kind: 'warning' })
      return
    }
    mango.ui.tabs.open('timeline', { title: 'Flight Recorder', key: 'main' })
  }
  mango.ui.tabs.register({ id: 'timeline', icon: 'history', header: 'none', restore: true, view: { component: Recorder } })
  mango.ui.navItems.register({
    id: 'timeline', title: 'Flight Recorder', icon: 'history',
    active: () => mango.ui.tabs.active()?.viewId === 'timeline', run: open,
  })
  mango.commands.register({ id: 'mark', title: say('Flight Recorder: Mark now', 'Flight Recorder: Zeit markieren'), icon: 'flag', run: () => setMark(Date.now()) })
  mango.commands.register({ id: 'open', title: say('Open Flight Recorder', 'Flight Recorder öffnen'), icon: 'history', keywords: 'timeline history handoff activity', run: open })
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
.fr-top,.fr-toolbar,.fr-overview,.fr-head,.fr-stats,.fr-ranges,.fr-search,.fr-row,.fr-entry,.fr-meta,.fr-file,.fr-tool,
.fr-root :is(h1,.fr-btn,.fr-link,.fr-primary,.fr-status,.fr-meta span) { display:flex; align-items:center; gap:8px; }
.fr-top,.fr-toolbar,.fr-overview { padding:14px 20px; flex-wrap:wrap; gap:10px; }
.fr-top h1 { margin-right:auto; font-size:17px; letter-spacing:-.4px; }
.fr-top h1 svg { width:21px; height:21px; color:var(--accent-ink); }
.fr-root :is(.fr-btn,.fr-link,.fr-primary,.fr-range,select,.fr-search,.fr-more) { border-radius:7px; padding:0 10px; height:31px; font-size:12px; font-weight:500; white-space:nowrap; justify-content:center; gap:6px; }
.fr-root :is(.fr-btn,select,.fr-search,.fr-more) { background:var(--bg-panel); border:1px solid var(--line); color:var(--fg-muted); }
.fr-root select { max-width:180px; }
.fr-root option { background:var(--bg-panel); color:var(--fg); }
.fr-root :is(.fr-btn,.fr-link,.fr-more,.fr-path,.fr-entry,.fr-range):enabled:hover { background:var(--bg-hover); color:var(--fg); }
.fr-root .fr-primary { background:var(--accent); color:var(--accent-fg); font-weight:600; }
.fr-root .fr-primary:enabled:hover { background:var(--accent-strong); }
.fr-ranges { border:1px solid var(--line); background:var(--bg-inset); padding:2px; gap:1px; border-radius:8px; }
.fr-root .fr-range { color:var(--fg-subtle); height:25px; padding:0 11px; border-radius:5px; }
.fr-root .fr-range[aria-pressed=true] { color:var(--fg); background:var(--bg-raised); }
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
.fr-toolbar { border-block:1px solid var(--line); gap:8px; padding-block:11px; }
.fr-search { flex:1; min-width:182px; }
.fr-search input { width:100%; min-width:0; outline:none!important; font-weight:400; }
.fr-search:focus-within { border-color:var(--accent); }
.fr-search input::placeholder,.fr-search svg,.fr-muted,.fr-btn span { color:var(--fg-subtle); }
.fr-split { display:grid; grid-template-columns:minmax(360px,43%) minmax(0,1fr); min-height:260px; flex:1; overflow:hidden; }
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
.fr-badge { color:var(--fr-tone); font-size:11px; }
.fr-children { display:flex; align-items:center; gap:7px; cursor:pointer; font-size:12px; color:var(--fg-muted); white-space:nowrap; }
.fr-folder { border-bottom:1px solid var(--line); }
.fr-root .fr-folder-head { display:flex; align-items:center; gap:9px; padding:13px 17px; width:100%; text-align:left; }
.fr-root .fr-folder-head:hover { background:var(--bg-hover); }
.fr-folder-head > svg:first-child { color:var(--fg-subtle); }
.fr-folder-head > svg:nth-child(2) { width:18px; height:18px; color:var(--accent-ink); }
.fr-total { display:inline-flex; align-items:center; gap:5px; flex:none; white-space:nowrap; font-variant-numeric:tabular-nums; color:var(--fg-muted); }
.fr-folder-head .fr-meta { flex-wrap:wrap; row-gap:3px; }
.fr-count { padding:2px 8px; border-radius:6px; background:var(--bg-raised); color:var(--fg-muted); font:11px var(--font-mono); }
.fr-children-list { border-left:1px solid var(--line-strong); margin-left:24px; background:var(--bg-canvas); }
.fr-children-list .fr-row:last-child { border-bottom:none; }
.fr-entry[aria-current=true] .fr-name span { color:var(--accent-ink); }
.fr-entry .fr-name { flex-wrap:wrap; }
.fr-root input[type=checkbox] { width:14px; height:14px; flex:none; accent-color:var(--accent); appearance:auto; }
.fr-row { position:relative; border-bottom:1px solid var(--line-soft); }
.fr-row input { position:absolute; left:18px; z-index:1; }
.fr-root .fr-entry { text-align:left; width:100%; min-width:0; padding:13px 15px 13px 43px; align-items:flex-start; gap:12px; }
.fr-entry[aria-current=true] { box-shadow:inset 3px 0 var(--accent); }
.fr-entry time,.fr-state { font:11px/19px var(--font-mono); color:var(--fg-subtle); }
.fr-state { display:grid; justify-items:end; gap:4px; }
.fr-status { font:500 11.5px var(--font-ui); color:var(--fg-subtle); white-space:nowrap; gap:5px!important; }
.fr-status[data-status=done] { color:var(--ripe-done-fg); }
.fr-status[data-status=error] { color:var(--ripe-error-fg); }
.fr-status[data-status=running],.fr-status[data-status=waiting] { color:var(--accent-ink); }
.fr-summary { min-width:0; flex:1; }
.fr-name,.fr-excerpt,.fr-summary .fr-meta,.fr-meta span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.fr-name { display:flex; align-items:center; gap:7px; font-weight:580; letter-spacing:-.1px; }
.fr-name span,.fr-snippet { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }

.fr-mail { margin-top:20px; border:1px solid var(--line); border-radius:10px; overflow:hidden; }
.fr-message + .fr-message { border-top:1px solid var(--line); }
.fr-root .fr-envelope { display:flex; align-items:center; width:100%; gap:9px; background:var(--bg-panel); padding:14px; text-align:left; font-size:12px; }
.fr-root .fr-envelope:hover { background:var(--bg-hover); }
.fr-envelope strong { white-space:nowrap; font-weight:600; }
.fr-envelope[aria-expanded=true] strong,.fr-envelope[aria-expanded=true] > svg { color:var(--accent-ink); }
.fr-envelope time { margin-left:auto; color:var(--fg-subtle); font-size:11px; white-space:nowrap; }
.fr-snippet { color:var(--fg-subtle); }
.fr-letter { padding:14px 16px 18px; }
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
.fr-bubble { flex:1; min-width:0; border:1px solid var(--line); border-radius:8px; overflow:hidden; }
.fr-byline { font-size:12px; color:var(--fg-subtle); padding:9px 13px; background:var(--bg-panel); border-bottom:1px solid var(--line-soft); }
.fr-byline strong { color:var(--fg); }
.fr-byline span,.fr-caption span,.fr-missing span { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.fr-body { padding:13px; line-height:1.6; }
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
  .fr-body { padding:10px; }
  .fr-root .fr-tab { font-size:11px; padding-inline:2px; }
}
@container (max-width:480px) {
  .fr-envelope .fr-status { display:none; }
  .fr-root .fr-envelope { padding:10px 8px; gap:5px; }
  .fr-letter { padding:10px; }
}
.fr-meta,.fr-excerpt { color:var(--fg-subtle); font-size:12px; margin-top:4px; }
.fr-meta span { gap:5px!important; }
.fr-meta svg { height:13px; width:13px; }
.fr-root .fr-more { margin:12px auto; display:block; }
.fr-detail { padding:20px 24px 36px; overflow-wrap:anywhere; user-select:text; }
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
  .fr-ranges { order:4; width:100%; }
  .fr-range { flex:1; }
  .fr-root .fr-search { min-width:100%; }
  .fr-root select { flex:1 1 28%; min-width:85px; padding:0 3px; }
  .fr-entry time { display:none; }
  .fr-chart { display:none; }
  .fr-stats { justify-content:space-between; width:100%; }
  .fr-top h1 { font-size:15px; width:100%; }
}
`
