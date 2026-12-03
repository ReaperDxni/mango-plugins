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
  { key: 'waiting', title: 'Needs you', hint: 'Asking for an approval or an answer', always: true },
  { key: 'running', title: 'Running', hint: 'An agent is working', always: true },
  { key: 'queued', title: 'Queued', hint: 'Message sent, agent not started', always: false },
  { key: 'working', title: 'Idle', hint: 'Turn finished, waiting for your next message', always: true },
  { key: 'error', title: 'Failed', hint: 'The last run ended in an error', always: false },
  { key: 'done', title: 'Done', hint: 'Marked done', always: false },
]

export const STATUS_LABELS = Object.fromEntries(STATUS_COLUMNS.map(c => [c.key, c.title]))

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

/** Whether a chat matches what the person typed in the search box (title, project, agent, branch). */
export function matchesQuery(thread, query) {
  const q = String(query ?? '').trim().toLowerCase()
  if (!q) return true
  const hay = [thread.title, projectName(thread.projectPath), agentLabel(thread.agent), thread.agent, thread.model, thread.branch]
  return hay.some(v => v && String(v).toLowerCase().includes(q))
}

function byUrgency(a, b) {
  const d = (URGENCY[a.thread.status] ?? 9) - (URGENCY[b.thread.status] ?? 9)
  return d !== 0 ? d : (b.thread.updatedAt ?? 0) - (a.thread.updatedAt ?? 0)
}

/**
 * Turn the chats into columns of cards.
 *   threads        every chat (archived ones too)
 *   groupBy        'status' | 'project' | 'agent'
 *   hiddenProjects project paths the person switched off
 *   query          search text
 *   showArchived   include archived chats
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
      cards.push({ thread, children: [] })
    }
  }
  for (const card of cards) card.children = children.get(card.thread.id) ?? []
  cards.sort(byUrgency)

  let columns
  if (groupBy === 'project') {
    const paths = [...new Set([...openProjects.filter(p => !hidden.has(p)), ...cards.map(c => c.thread.projectPath)])]
    columns = paths.map(path => ({
      key: `project:${path}`,
      title: projectName(path),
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
    columns = STATUS_COLUMNS.map(col => ({
      key: `status:${col.key}`,
      title: col.title,
      hint: col.hint,
      status: col.key,
      always: col.always,
      cards: cards.filter(c => c.thread.status === col.key),
    })).filter(col => col.always || col.cards.length > 0)
  }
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

/* ------------------------------------------------------------------ styles */

const CSS = `
.mc { display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--bg-canvas); color: var(--fg); font-family: var(--font-ui); }
.mc-top { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); padding: var(--space-3) var(--space-4); border-bottom: 1px solid var(--line-soft); }
.mc-title { font-size: var(--text-lg); font-weight: 600; margin-right: var(--space-2); }
.mc-sum { font-size: var(--text-sm); color: var(--fg-subtle); display: flex; gap: var(--space-3); }
.mc-sum b { color: var(--fg-muted); font-weight: 600; }
.mc-spacer { flex: 1; }
.mc-seg { display: inline-flex; border: 1px solid var(--line); border-radius: var(--radius-sm); overflow: hidden; }
.mc-seg button { background: transparent; color: var(--fg-subtle); border: 0; padding: 4px 10px; font: inherit; font-size: var(--text-sm); cursor: pointer; }
.mc-seg button + button { border-left: 1px solid var(--line); }
.mc-seg button:hover { background: var(--bg-hover); color: var(--fg); }
.mc-seg button[aria-pressed="true"] { background: var(--accent-soft); color: var(--accent-ink); }
.mc-search { background: var(--bg-inset); color: var(--fg); border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 4px 10px; font: inherit; font-size: var(--text-sm); width: 200px; }
.mc-search:focus { outline: none; border-color: var(--accent-line); }
.mc-chips { display: flex; flex-wrap: wrap; gap: var(--space-2); padding: var(--space-2) var(--space-4); border-bottom: 1px solid var(--line-soft); align-items: center; }
.mc-chips label { font-size: var(--text-xs); color: var(--fg-subtle); margin-right: var(--space-1); }
.mc-chip { display: inline-flex; align-items: center; gap: 6px; background: var(--bg-panel); color: var(--fg-muted); border: 1px solid var(--line); border-radius: var(--radius-pill); padding: 2px 10px 2px 4px; font: inherit; font-size: var(--text-xs); cursor: pointer; }
.mc-chip[aria-pressed="false"] { opacity: 0.45; }
.mc-chip:hover { background: var(--bg-hover); }
.mc-check { display: inline-flex; gap: 6px; align-items: center; font-size: var(--text-xs); color: var(--fg-subtle); cursor: pointer; }
.mc-board { flex: 1; min-height: 0; display: flex; gap: var(--space-3); padding: var(--space-4); overflow: auto; align-items: flex-start; }
.mc-col { flex: 0 0 292px; display: flex; flex-direction: column; gap: var(--space-2); background: var(--bg-app); border: 1px solid var(--line-soft); border-radius: var(--radius-md); padding: var(--space-2); max-height: 100%; min-height: 120px; }
.mc-col-head { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-1) var(--space-2); font-size: var(--text-sm); font-weight: 600; color: var(--fg-muted); }
.mc-col-head .mc-count { color: var(--fg-faint); font-weight: 500; font-size: var(--text-xs); }
.mc-col-head .mc-pip { width: 8px; height: 8px; border-radius: 50%; background: var(--ripe-idle); }
.mc-col[data-status="waiting"] .mc-pip { background: var(--ripe-waiting); }
.mc-col[data-status="running"] .mc-pip { background: var(--ripe-running); }
.mc-col[data-status="queued"] .mc-pip { background: var(--ripe-queued); }
.mc-col[data-status="error"] .mc-pip { background: var(--ripe-error); }
.mc-col[data-status="done"] .mc-pip { background: var(--ripe-done); }
.mc-cards { display: flex; flex-direction: column; gap: var(--space-2); overflow-y: auto; min-height: 0; }
.mc-empty { font-size: var(--text-xs); color: var(--fg-faint); padding: var(--space-3) var(--space-2); }
.mc-card { display: flex; flex-direction: column; gap: 6px; background: var(--bg-panel); border: 1px solid var(--line); border-radius: var(--radius-md); padding: var(--space-3); cursor: pointer; text-align: left; color: inherit; font: inherit; }
.mc-card:hover { background: var(--bg-raised); border-color: var(--line-strong); }
.mc-card[data-status="waiting"] { border-color: var(--ripe-waiting); }
.mc-card[data-status="error"] { border-color: var(--ripe-error); }
.mc-card-top { display: flex; align-items: center; gap: var(--space-2); }
.mc-card-title { flex: 1; min-width: 0; font-size: var(--text-md); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mc-agent { font-size: var(--text-2xs); color: var(--fg-subtle); background: var(--bg-inset); border: 1px solid var(--line-soft); border-radius: var(--radius-pill); padding: 1px 8px; white-space: nowrap; }
.mc-where { display: flex; align-items: center; gap: var(--space-2); font-size: var(--text-xs); color: var(--fg-subtle); min-width: 0; }
.mc-where span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mc-doing { font-size: var(--text-sm); color: var(--fg-muted); line-height: var(--leading-tight); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.mc-card[data-status="waiting"] .mc-doing { color: var(--ripe-waiting-fg); }
.mc-card[data-status="error"] .mc-doing { color: var(--ripe-error-fg); }
.mc-foot { display: flex; align-items: center; gap: var(--space-2); font-size: var(--text-2xs); color: var(--fg-faint); }
.mc-foot .mc-spacer { flex: 1; }
.mc-pill { display: inline-flex; align-items: center; gap: 5px; font-size: var(--text-2xs); font-weight: 600; color: var(--fg-subtle); }
.mc-pill::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: var(--ripe-idle); }
.mc-pill[data-status="waiting"] { color: var(--ripe-waiting-fg); }
.mc-pill[data-status="waiting"]::before { background: var(--ripe-waiting); }
.mc-pill[data-status="running"] { color: var(--ripe-running-fg); }
.mc-pill[data-status="running"]::before { background: var(--ripe-running); }
.mc-pill[data-status="queued"]::before { background: var(--ripe-queued); }
.mc-pill[data-status="error"] { color: var(--ripe-error-fg); }
.mc-pill[data-status="error"]::before { background: var(--ripe-error); }
.mc-pill[data-status="done"]::before { background: var(--ripe-done); }
.mc-board[data-layout="cards"] { flex-direction: column; align-items: stretch; gap: var(--space-5); }
.mc-board[data-layout="cards"] .mc-col { flex: none; background: transparent; border: 0; padding: 0; max-height: none; min-height: 0; }
.mc-board[data-layout="cards"] .mc-col-head { padding: 0 var(--space-1); font-size: var(--text-md); }
.mc-board[data-layout="cards"] .mc-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: var(--space-3); overflow: visible; }
.mc-board[data-layout="cards"] .mc-card { padding: var(--space-4); gap: var(--space-2); box-shadow: 0 1px 0 var(--line-soft); transition: transform var(--dur-fast) var(--ease-out), border-color var(--dur-fast); }
.mc-board[data-layout="cards"] .mc-card:hover { transform: translateY(-1px); }
.mc-board[data-layout="cards"] .mc-card-title { font-size: var(--text-lg); }
.mc-board[data-layout="cards"] .mc-doing { -webkit-line-clamp: 3; min-height: 2.5em; }
.mc-board[data-layout="cards"] .mc-empty { padding: var(--space-1); }
.mc-none { display: flex; flex-direction: column; align-items: center; justify-content: center; flex: 1; gap: var(--space-3); color: var(--fg-subtle); font-size: var(--text-md); }
`

/* ------------------------------------------------------------------ plugin */

export function activate(mango) {
  const { defineComponent, h, ref, computed, onMounted, onUnmounted } = mango.vue
  const { Button, IconButton, Icon, ThreadDot, ProjectBadge } = mango.ui.components

  mango.theme.addStyles(CSS)

  /** The person's own view choices; kept across restarts. Settings supply the first values. */
  const view = ref({
    groupBy: mango.settings.get('groupBy') || 'status',
    layout: 'cards',
    hiddenProjects: [],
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

  /* ---- the board */

  const Board = defineComponent({
    setup() {
      // Relative times ("4m") need a clock; the chats themselves are reactive on their own.
      const now = ref(Date.now())
      let timer
      onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 5000) })
      onUnmounted(() => clearInterval(timer))

      const columns = computed(() =>
        buildBoard({
          threads: threads(),
          groupBy: view.value.groupBy,
          hiddenProjects: view.value.hiddenProjects,
          query: view.value.query,
          showArchived: view.value.showArchived,
          showSubagents: Boolean(mango.settings.get('showSubagents')),
          openProjects: mango.workspace.openProjects(),
        }),
      )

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
      const cardMenu = (event, thread) => {
        event.preventDefault()
        const live = thread.status === 'running' || thread.status === 'queued'
        void mango.ui.contextMenu({ x: event.clientX, y: event.clientY }, [
          { label: 'Open chat', icon: 'external-link', onSelect: () => mango.chat.show(thread.id) },
          { label: 'Stop', icon: 'square', disabled: !live, onSelect: () => stop(thread) },
          { label: 'Rename', icon: 'pencil', onSelect: () => rename(thread) },
        ])
      }

      const card = ({ thread, children }) => {
        const live = thread.status === 'running' || thread.status === 'queued'
        const doing = activityOf(thread)
        const working = children.filter(c => c.status === 'running').length
        return h('div', {
          key: thread.id, class: 'mc-card', role: 'button', tabindex: 0, 'data-status': thread.status,
          onClick: () => mango.chat.show(thread.id),
          onKeydown: e => { if (e.key === 'Enter') mango.chat.show(thread.id) },
          onContextmenu: e => cardMenu(e, thread),
        }, [
          h('div', { class: 'mc-card-top' }, [
            h(ThreadDot, { threadId: thread.id }),
            h('div', { class: 'mc-card-title', title: thread.title }, thread.title || 'Untitled chat'),
            h('span', { class: 'mc-agent', title: thread.model || undefined }, agentLabel(thread.agent)),
          ]),
          h('div', { class: 'mc-where' }, [
            h(ProjectBadge, { path: thread.projectPath, size: 'sm' }),
            h('span', {}, projectName(thread.projectPath)),
            thread.branch ? h('span', { title: thread.worktree || undefined }, `· ${thread.branch}`) : null,
          ]),
          doing ? h('div', { class: 'mc-doing' }, doing) : null,
          h('div', { class: 'mc-foot' }, [
            h('span', { class: 'mc-pill', 'data-status': thread.status }, STATUS_LABELS[thread.status] ?? thread.status),
            h('span', {}, `· ${ago(thread.updatedAt ?? 0, now.value)}`),
            children.length
              ? h('span', {}, `· ${children.length} sub-agent${children.length === 1 ? '' : 's'}${working ? `, ${working} running` : ''}`)
              : null,
            h('span', { class: 'mc-spacer' }),
            live
              ? h(IconButton, { label: 'Stop', size: 'sm', onClick: e => { e.stopPropagation(); stop(thread) } }, () => h(Icon, { icon: 'square' }))
              : null,
          ]),
        ])
      }

      const column = col =>
        h('section', { class: 'mc-col', 'data-status': col.status ?? '', key: col.key }, [
          h('header', { class: 'mc-col-head', title: col.hint || undefined }, [
            col.projectPath ? h(ProjectBadge, { path: col.projectPath, size: 'sm' }) : h('span', { class: 'mc-pip' }),
            h('span', {}, col.title),
            h('span', { class: 'mc-count' }, String(col.cards.length)),
            h('span', { class: 'mc-spacer' }),
            col.projectPath
              ? h(IconButton, { label: 'New chat in this project', size: 'sm', onClick: () => newChat(col.projectPath) }, () => h(Icon, { icon: 'plus' }))
              : null,
          ]),
          h('div', { class: 'mc-cards' }, col.cards.length
            ? col.cards.map(card)
            : [h('div', { class: 'mc-empty' }, 'Nothing here.')]),
        ])

      const seg = (options, current, onPick) =>
        h('div', { class: 'mc-seg', role: 'group' }, options.map(([value, label]) =>
          h('button', { type: 'button', 'aria-pressed': String(current === value), onClick: () => onPick(value) }, label)))

      return () => {
        const all = threads()
        const sum = tally(all)
        const projects = [...new Set([...mango.workspace.openProjects(), ...all.map(t => t.projectPath)])]
        const empty = columns.value.every(c => c.cards.length === 0) && all.filter(t => !t.archived).length === 0

        return h('div', { class: 'mc' }, [
          h('div', { class: 'mc-top' }, [
            h('div', { class: 'mc-title' }, 'Mission Control'),
            h('div', { class: 'mc-sum' }, [
              h('span', {}, [h('b', {}, String(sum.running + sum.queued)), ' running']),
              h('span', {}, [h('b', {}, String(sum.waiting)), ' need you']),
              h('span', {}, [h('b', {}, String(sum.error)), ' failed']),
              h('span', {}, [h('b', {}, String(sum.total)), ' chats']),
            ]),
            h('div', { class: 'mc-spacer' }),
            seg([['status', 'Status'], ['project', 'Project'], ['agent', 'Agent']], view.value.groupBy, v => patch({ groupBy: v })),
            seg([['cards', 'Cards'], ['columns', 'Columns']], view.value.layout, v => patch({ layout: v })),
            h('input', {
              class: 'mc-search', type: 'search', placeholder: 'Filter chats', value: view.value.query,
              onInput: e => { view.value = { ...view.value, query: e.target.value } },
            }),
            h(Button, { variant: 'primary', size: 'sm', onClick: () => newChat() }, () => [h(Icon, { icon: 'plus' }), 'New chat']),
          ]),
          projects.length > 1 || view.value.hiddenProjects.length
            ? h('div', { class: 'mc-chips' }, [
                h('label', {}, 'Projects'),
                ...projects.map(path => {
                  const on = !view.value.hiddenProjects.includes(path)
                  return h('button', {
                    type: 'button', class: 'mc-chip', 'aria-pressed': String(on), title: path,
                    onClick: () => patch({
                      hiddenProjects: on ? [...view.value.hiddenProjects, path] : view.value.hiddenProjects.filter(p => p !== path),
                    }),
                  }, [h(ProjectBadge, { path, size: 'sm' }), projectName(path)])
                }),
                h('span', { class: 'mc-spacer' }),
                h('label', { class: 'mc-check' }, [
                  h('input', { type: 'checkbox', checked: view.value.showArchived, onChange: e => patch({ showArchived: e.target.checked }) }),
                  'Archived',
                ]),
              ])
            : null,
          empty
            ? h('div', { class: 'mc-none' }, [
                h('div', {}, 'No chats yet. Start one and it shows up here.'),
                h(Button, { variant: 'primary', onClick: () => newChat() }, () => 'New chat'),
              ])
            : h('div', { class: 'mc-board', 'data-layout': view.value.layout }, columns.value.map(column)),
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
      const live = t.running + t.queued
      if (t.waiting) return `${t.waiting} need you`
      return live ? `${live} running` : ''
    },
    tooltip: () => {
      const t = tally(threads())
      return `${t.running + t.queued} running, ${t.waiting} need you, ${t.error} failed. Open Mission Control.`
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
    const label = `${thread.title || 'A chat'} · ${projectName(thread.projectPath)}`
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
