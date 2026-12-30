import {validateStudio} from './studio.ts'
import { autoLinkTarget, baseline, loadFile, type Link, type Workspace } from './workspace'
import { computed, onMounted, onUnmounted, ref, shallowRef, triggerRef } from 'vue'
import { create, session, starter, type Project, type Storage } from './projects'
import { InputError, validate, type Config } from './model.ts'

export function useEditor(store: Storage, workspace?: Workspace) {
  let recentKey: string | undefined
  let closed = false
  onUnmounted(() => { closed = true })
  type Session = ReturnType<typeof session>
  const sessions = new Map<string, Session>()
  const active = shallowRef<Session>()
  const error = ref('')
  const invalid = ref(0)
  const status = ref(new Map<string, string>())
  const current = computed(() => active.value?.value)
  const config = computed(() => current.value!.config)
  const projects = computed(() => {
    if (!active.value) return []
    return [...sessions.values()].map((s) => s.value)
  })
  const saving = computed(() => status.value.get(current.value?.id ?? '') ?? 'Saved locally')
  function persist() {
    persistSession(active.value!)
  }
  function persistSession(s: Session) {
    const snapshot = s.value
    status.value.set(snapshot.id, 'Saving…')
    s.save()
      .then(() => {
        if (s.value === snapshot) status.value.set(snapshot.id, 'Saved locally')
      })
      .catch(() => {
        if (s.value === snapshot) status.value.set(snapshot.id, 'Not saved')
        if (s !== active.value && snapshot.template) error.value = 'Template save failed. Open the template project to retry.'
      })
    triggerRef(active)
  }
  function select(id: string) {
    active.value = sessions.get(id)
    try {
      store.remember(id, recentKey)
    } catch {
      error.value = 'Could not remember the last project.'
    }
  }
  function add(project: Project, open = true) {
    const created = session(store, { project, revision: 0 })
    sessions.set(project.id, created)
    if (open) select(project.id)
    persistSession(created)
  }
  function update(mutator: (draft: Config) => void, name?: string) {
    error.value = ''
    try {
      active.value!.change(mutator, name)
      persist()
      return true
    } catch (e) {
      invalid.value++
      error.value = e instanceof InputError ? e.message : 'Could not apply this edit.'
      return false
    }
  }
  function bind(link?: Link, incoming?: Config) {
    active.value!.bind(link, incoming)
    persist()
  }
  function history(method: 'undo' | 'redo') {
    error.value = ''
    active.value![method]()
    persist()
  }
  async function openDefault(workspace: Workspace) {
    const target = await autoLinkTarget(workspace)
    if (!target || closed) return false
    const { key, path } = target
    const last = store.recent(key)
    const remembered = last && sessions.get(last)?.value
    const existing = [...sessions.values()].find(({ value }) =>
      value.link?.root === workspace.root && value.link.path === path,
    )
    // Keep an explicit project selection, including a draft unlinked by the user.
    const project = remembered && (!remembered.link || remembered.link.root === workspace.root)
      ? remembered : existing?.value
    if (project) {
      recentKey = key
      select(project.id)
      return true
    }
    const text = await workspace.read(path)
    const { config, legacy } = loadFile(text)
    if (legacy) throw new Error('Auto-link requires version 1.')
    const draft = create(config.server.name, config)
    draft.link = await baseline(workspace.root, path, false, text, config)
    if (closed) return false
    recentKey = key
    add(draft)
    return true
  }
  onMounted(async () => {
    try {
      const entries = await store.load()
      for (const entry of entries) {
        entry.project.config = validate(entry.project.config)
        if(entry.project.studio) entry.project.studio=validateStudio(entry.project.studio)
        sessions.set(entry.project.id, session(store, entry))
      }
      if (closed) return
      if (workspace) {
        try {
          if (await openDefault(workspace)) return
        } catch {
          error.value = 'Could not open the default workspace configuration. Check discord-designer.json and config/server.json, then reopen the tab.'
        }
        if (closed) return
      }
      const recent = store.recent()
      if (entries.length) select(recent && sessions.has(recent) ? recent : entries[0]!.project.id)
      else add(create('Orbit Community', starter('Orbit Community', 'Community')))
    } catch {
      error.value = 'Cannot open local project storage. Check access and reopen the designer.'
    }
  })
  return { active, current, projects, config, error, invalid, saving, persist, select, add, update, history, bind }
}
