import { createApp } from 'vue'
import Dashboard from './Dashboard.vue'
import type { Entry, Storage } from './projects'

// The browser preview is independent of Mango and has no filesystem bridge.
const db = new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open('discord-server-designer', 1)
  request.onupgradeneeded = () => request.result.createObjectStore('projects')
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})
const store: Storage = {
  async load() {
    const read = (await db).transaction('projects').objectStore('projects').getAll()
    return new Promise((resolve, reject) => {
      read.onsuccess = () => resolve(read.result)
      read.onerror = () => reject(read.error)
    })
  },
  async save(project, expected) {
    const tx = (await db).transaction('projects', 'readwrite')
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(expected + 1)
      tx.onabort = () => reject(new Error('Save failed.'))
      const table = tx.objectStore('projects')
      const read = table.get(project.id)
      read.onsuccess = () => {
        if (((read.result as Entry | undefined)?.revision ?? 0) !== expected) return tx.abort()
        table.put({ project, revision: expected + 1 }, project.id)
      }
    })
  },
  recent: () => localStorage.getItem('designer.recent') ?? undefined,
  remember: (id) => localStorage.setItem('designer.recent', id),
}
createApp(Dashboard, { store }).mount('#app')
