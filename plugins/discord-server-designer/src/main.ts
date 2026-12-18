import { defineComponent, h } from 'vue'
import type { MangoPluginApi, TabContext } from '../mango-plugin'
import type { Project, Storage, Workspace } from './projects'
import Dashboard from './Dashboard.vue'

export function activate(mango: MangoPluginApi) {
  const title = 'Discord Server Designer'
  const collection = 'servers'
  const pending = new Set<Promise<unknown>>()
  const store: Storage = {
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
    recent: () => mango.storage.get<string>('recent'),
    remember: (id) => mango.storage.set('recent', id),
  }
  mango.onBeforeClose(async () => {
    await Promise.allSettled([...pending])
  })
  function workspace(root: string): Workspace | undefined {
    if (!root || root.startsWith('env://')) return
    return {
      root,
      async save(filename, value) {
        if (mango.workspace.activeProject() !== root || !/^server-[a-f0-9-]{36}\.json$/.test(filename))
          throw new Error('Invalid destination.')
        if ((await mango.files.list(root)).some((f) => f.name.toLowerCase() === filename))
          throw new Error('File exists.')
        await mango.files.write(root.replace(/[\\/]$/, '') + '/' + filename, value)
        await mango.git.refresh(root).catch(() => {})
      },
    }
  }
  const Tab = defineComponent({
    props: ['ctx'],
    setup(props: { ctx: TabContext }) {
      const destination = workspace(props.ctx.projectPath ?? '')
      return () => h(Dashboard, { store, workspace: destination })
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
  mango.chat.slashCommands.register({ name: 'discord-designer', description: 'Open ' + title, run: open })
}
