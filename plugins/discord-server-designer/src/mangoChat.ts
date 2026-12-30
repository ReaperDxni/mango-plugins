import { shallowRef, type ShallowRef } from 'vue'
import type { MangoPluginApi } from '../mango-plugin'
import { designPrompt, readReply, type DesignAction } from './chatDesign'
import type { Project } from './projects'
export interface RequestState {
  status: 'draft' | 'waiting' | 'ready' | 'error'
  task: string
  project?: string
  snapshot?: string
  thread?: string
  nonce?: string
  auto?: boolean
  actions?: DesignAction[]
}
export interface ChatPort {
  state: ShallowRef<RequestState | undefined>
  current?: Project
  send(task: string, share: boolean, auto: boolean): void
  show(): void
  reset(): void
}
export function installChat(mango: MangoPluginApi, open: () => void) {
  const { chat, workspace } = mango
  const ports = new Map<string, ChatPort>()
  const active = (root: string) => workspace.activeProject() === root
  function begin(port: ChatPort, thread: string, task: string, share: boolean, auto: boolean) {
    const item = port.current!
    const nonce = crypto.randomUUID()
    const text = designPrompt(nonce, task, share ? item.config : undefined)
    port.state.value = {
      status: 'waiting',
      project: item.id,
      snapshot: JSON.stringify(item),
      task,
      thread,
      nonce,
      auto,
    }
    return text
  }
  function portFor(root: string) {
    if (!root || !chat.onTurnEnd || !chat.create || !chat.get || !chat.send) return
    const existing = ports.get(root)
    if (existing) return existing
    const state = shallowRef<RequestState>()
    const port: ChatPort = {
      state,
      send(task, share, auto) {
        if (!active(root) || !port.current || state.value?.status === 'waiting') throw Error()
        const thread = chat.create({ projectPath: root, title: 'Discord · ' + task.slice(0, 48) })
        if (thread.projectPath !== root || !active(root)) throw Error()
        const text = begin(port, thread.id, task, share, auto)
        const previous = state.value!
        void chat.send(thread.id, text).catch(() => {
          if (state.value === previous) {
            state.value = { ...previous, status: 'error' }
            if (active(root)) open()
          }
        })
      },
      show() {
        const id = state.value?.thread
        if (id && active(root) && chat.get(id)?.projectPath === root) chat.show(id)
      },
      reset() {
        state.value = undefined
      },
    }
    ports.set(root, port)
    return port
  }
  chat.onTurnEnd?.((thread, ok) => {
    for (const [root, port] of ports) {
      const job = port.state.value
      if (job?.status !== 'waiting' || job.thread !== thread) continue
      try {
        const source = chat.get(thread)
        const last = source?.messages.at(-1)
        if (
          !ok ||
          source?.projectPath !== root ||
          !last ||
          last.role !== 'agent' ||
          last.outcome === 'error' ||
          last.outcome === 'stopped'
        )
          throw Error()
        const result = last.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n')
        const actions = readReply(result, job.nonce!)
        port.state.value = { ...job, actions, status: 'ready', auto: job.auto && active(root) }
      } catch {
        port.state.value = { ...job, status: 'error' }
      }
      if (active(root)) open()
    }
  })
  function slash(ctx: { threadId: string; args: string; projectPath: string | null }) {
    const task = ctx?.args?.trim()
    if (!task) {
      open()
      return
    }
    const root = ctx.projectPath
    if (!root || !active(root) || chat.get(ctx.threadId)?.projectPath !== root || task.length > 2000) {
      mango.ui.toast({ title: 'Open the matching project and use up to 2,000 characters.', kind: 'warning' })
      return
    }
    const port = portFor(root)
    if (!port || port.state.value) {
      open()
      mango.ui.toast({ title: 'Finish the current design request first.', kind: 'warning' })
      return
    }
    if (!port.current) {
      port.state.value = { task, status: 'draft' }
      open()
      return
    }
    // Slash commands send the typed task only. The outline requires a separate choice.
    return begin(port, ctx.threadId, task, false, false)
  }
  chat.slashCommands.register({
    name: 'discord-designer',
    description: 'Open Discord Server Designer',
    argumentHint: 'optional task',
    run: slash,
  })
  // The short alias can already belong to another plugin.
  if (typeof chat.onTurnEnd === 'function') {
    try {
      chat.slashCommands.register({
        name: 'discord',
        description: 'Prepare Discord layout or concept art',
        argumentHint: 'task',
        run: slash,
      })
    } catch {
      mango.ui.toast({ title: '/discord unavailable. Use /discord-designer instead.', kind: 'warning' })
    }
  }
  return portFor
}
