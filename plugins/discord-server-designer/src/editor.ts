import type { Link } from './workspace'
import { computed, onMounted, ref, shallowRef, triggerRef } from 'vue'
import { create, session, starter, type Project, type Storage } from './projects'
import { InputError, validate, type Config } from './model.ts'

export function useEditor(store: Storage) {
  type Session = ReturnType<typeof session>
  const sessions = new Map<string, Session>()
  const active = shallowRef<Session>()
  const error = ref('')
  const invalid = ref(0)
  const status = ref(new Map<string, string>())
  const current = computed(() => active.value?.value)
  const config = computed(() => current.value!.config)
  const projects = computed(() => {
    if (!current.value) return []
    return [...sessions.values()].map((s) => s.value)
  })
  const saving = computed(() => status.value.get(current.value?.id ?? '') ?? 'Saved locally')
  function persist() {
    const s = active.value!
    const snapshot = s.value
    status.value.set(snapshot.id, 'Saving…')
    s.save()
      .then(() => {
        if (s.value === snapshot) status.value.set(snapshot.id, 'Saved locally')
      })
      .catch(() => {
        if (s.value === snapshot) status.value.set(snapshot.id, 'Not saved')
      })
    triggerRef(active)
  }
  function select(id: string) {
    active.value = sessions.get(id)
    try {
      store.remember(id)
    } catch {
      error.value = 'Could not remember the last project.'
    }
  }
  function add(project: Project) {
    sessions.set(project.id, session(store, { project, revision: 0 }))
    select(project.id)
    persist()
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
  onMounted(async () => {
    try {
      const entries = await store.load()
      for (const entry of entries) {
        entry.project.config = validate(entry.project.config)
        sessions.set(entry.project.id, session(store, entry))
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
