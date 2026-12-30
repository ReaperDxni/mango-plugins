import { onMounted, ref } from 'vue'
import { checkedLibrary, parseLibrary, type ServerStyle } from './serverStyles'
import type { DocumentStore } from './projects'

export function useStyleLibrary(store?: DocumentStore) {
  const saved = ref<ServerStyle[]>([])
  const error = ref('')
  const busy = ref(false)
  const ready = ref(false)
  let revision = 0

  async function reload() {
    if (!store || busy.value) return
    busy.value = true
    error.value = ''
    try {
      const data = await store.read('library')
      if (data && (!Number.isSafeInteger(data.revision) || data.revision < 1)) throw Error()
      saved.value = data ? parseLibrary(data.source) : []
      revision = data?.revision ?? 0
      ready.value = true
    } catch {
      ready.value = false
      error.value = 'Could not read the library. Your saved styles are protected from changes.'
    } finally {
      busy.value = false
    }
  }
  onMounted(reload)
  async function write(values: ServerStyle[]) {
    if (!store || !ready.value || busy.value) return false
    let next
    try {
      next = checkedLibrary(values)
    } catch (e) {
      error.value = (e as Error).message
      return false
    }
    busy.value = true
    error.value = ''
    try {
      revision = await store.write('library', JSON.stringify(next), revision)
      saved.value = next
      return true
    } catch {
      ready.value = false
      error.value = 'Could not save. Reload the library to check for changes. Your draft will stay here.'
      return false
    } finally {
      busy.value = false
    }
  }
  return { saved, ready, error, busy, reload, write }
}
