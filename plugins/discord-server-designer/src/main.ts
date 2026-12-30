import { defineComponent, h, onScopeDispose, ref } from 'vue'
import type { MangoPluginApi, TabContext } from '../mango-plugin'
import { replaceChecked, resolvePath, safeName, type Workspace } from './workspace'
import type { DocumentStore, Project, Storage } from './projects'
import { destination, saveCommunity } from './administration'
import { saveBotManagement } from './bot-management'
import { installChat } from './mangoChat'
import Dashboard from './Dashboard.vue'

export function activate(mango: MangoPluginApi) {
  const title = 'Discord Server Designer'
  const collection = 'servers'
  const pending = new Set<Promise<unknown>>()
  function documents(collection: string): DocumentStore {
    return {
      async read(id) {
        const doc = await mango.data.get(collection, id)
        if (!doc || doc.deleted) return null
        return { source: JSON.stringify(doc.data), revision: doc.rev }
      },
      async write(id, source, expectedRev) {
        const target = { collection, id, expectedRev }
        const request = mango.data.write([source === null ? { ...target, op: 'delete' }
          : { ...target, op: 'put', data: JSON.parse(source) }])
        pending.add(request)
        try { return (await request)[0]!.rev }
        finally { pending.delete(request) }
      },
    }
  }
  const store: Storage = {
    checkpoints: {
      async list(projectId) {
        return (await mango.data.list('checkpoints-' + projectId)).map(doc => doc.data)
      },
      async add(point) {
        const request = mango.data.write([{ op: 'put', collection: 'checkpoints-' + point.projectId,
          id: point.id, data: point, expectedRev: 0 }])
        pending.add(request)
        try { await request } finally { pending.delete(request) }
      },
    },
    progress: documents('simulations'),
    styles: documents('styles'),
    async load() {
      return (await mango.data.list<Project>(collection)).map((doc) => ({ project: doc.data!, revision: doc.rev }))
    },
    async save(project, expectedRev) {
      const request = mango.data.write([{ op: 'put', collection, id: project.id, data: project, expectedRev }])
      pending.add(request)
      try {
        return (await request)[0]!.rev
      } finally {
        pending.delete(request)
      }
    },
    recent: (key = 'recent') => mango.storage.get<string>(key),
    remember: (id, key = 'recent') => mango.storage.set(key, id),
  }
  mango.onBeforeClose(async () => {
    await Promise.allSettled([...pending])
  })
  function workspace(root: string): Workspace | undefined {
    if (!root) return
    // A restored tab belongs to its original workspace, even while another project is active.
    const active = ref(mango.workspace.activeProject() === root)
    const project = mango.workspace.onProjectChange?.(path => { active.value = path === root })
    const syncActive = () => { active.value = mango.workspace.activeProject() === root }
    window.addEventListener('focus', syncActive)
    onScopeDispose(() => {
      active.value = false
      project?.dispose()
      window.removeEventListener('focus', syncActive)
    })
    function absolute(path: string, folder = false) {
      if (!active.value || mango.workspace.activeProject() !== root) throw new Error('Inactive workspace.')
      return resolvePath(root, path, folder)
    }
    const read = (path: string) => mango.files.read(absolute(path))
    async function write(path: string, value: string) {
      await mango.files.write(absolute(path), value)
      await mango.git.refresh(root).catch(() => {})
    }
    return {
      root,
      get active() { return active.value },
      read,
      async list(folder) {
        const entries = await mango.files.list(absolute(folder, true))
        return entries.filter((e) => safeName(e.name) && (e.isDir || /\.json$/i.test(e.name)))
      },
      browse(url) {
        const target = new URL(url)
        if (target.origin === 'https://discord.com' && mango.workspace.activeProject() === root)
          mango.workspace.openBrowser(target.href)
      },
      open(path) {
        mango.workspace.openFile(absolute(path))
      },
      subscribe(handler) {
        const changed = (path: string | null) => {
          if (path === root && mango.workspace.activeProject() === root) handler()
        }
        const files = mango.files.onChange?.(changed)
        const focus = () => changed(mango.workspace.activeProject())
        window.addEventListener('focus', focus)
        return () => {
          files?.dispose()
          window.removeEventListener('focus', focus)
        }
      },
      async saveBot(link, value, expected, current) {
        const request = saveBotManagement(this, link, value, expected, current, write)
        pending.add(request)
        try { await request } finally { pending.delete(request) }
      },
      async saveCommunity(link, value, expected, config, current) {
        const prefix = destination(this, link)
        if (prefix === undefined) throw new Error('Invalid community destination.')
        await saveCommunity(prefix, value, expected, config, this, write, current)
      },
      async replace(path, value, expected) {
        await replaceChecked(path, value, expected, read, write)
      },
      async save(filename, value) {
        if (mango.workspace.activeProject() !== root || !/^server-[a-f0-9-]{36}\.json$/.test(filename))
          throw new Error('Invalid destination.')
        if ((await mango.files.list(root)).some((f) => f.name.toLowerCase() === filename))
          throw new Error('File exists.')
        await write(filename, value)
      },
    }
  }
  const chatFor = installChat(mango, open)
  const Tab = defineComponent({
    props: ['ctx'],
    setup(props: { ctx: TabContext }) {
      const destination = workspace(props.ctx.projectPath ?? '')
      const chat = chatFor(props.ctx.projectPath ?? '')
      return () => h(Dashboard, { store, workspace: destination, chat })
    },
  })
  const id = 'designer'
  const icon = 'layers'
  mango.ui.tabs.register({ id, icon, restore: true, header: 'none', view: { component: Tab } })
  function open() {
    if (!mango.workspace.activeProject()) {
      mango.ui.toast({ title: 'Open a Mango project first', kind: 'warning' })
      return
    }
    mango.ui.tabs.open(id, { title, key: 'main' })
  }
  mango.ui.navItems.register({ id, icon, title, active: () => mango.ui.tabs.active()?.viewId === id, run: open })
  mango.commands.register({ id: 'open', title: 'Open ' + title, icon, run: open })
}
