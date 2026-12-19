import test from 'node:test'
import assert from 'node:assert/strict'
import { missionHost, missionChanges, missionCheckoutChanges } from './main.js'

function setup() {
  const project = '/repo', remote = 'env://host/dev/repo'
  const chats = [], sent = [], stopped = [], trees = []
  const chat = {
    list: path => chats.filter(t => t.projectPath === path),
    get: id => chats.find(t => t.id === id),
    draft: id => chat.get(id).draft,
    rename: (id, title) => { chat.get(id).title = title },
    send: async (id, text) => { sent.push({ id, text }) },
    stop: id => stopped.push(id),
  }
  const threads = {
    activePane: { threadId: 'board' }, tabs: ['board'],
    show(id) { this.activePane.threadId = id },
    closeTab(id) { this.tabs = this.tabs.filter(x => x !== id) },
    create(projectPath, agent, branch = null, worktree = null, awaitingWorktree = false) {
      const blank = chat.list(projectPath).find(t => t.worktree === worktree && t.awaitingWorktree === awaitingWorktree &&
        t.title === 'New chat' && !t.messages.length)
      if (blank) return blank
      const t = { id: String(chats.length), projectPath, agent, branch, worktree, awaitingWorktree,
        model: 'default', mode: 'auto', title: 'New chat', status: 'working', messages: [] }
      chats.push(t)
      this.show(t.id)
      this.tabs.push(t.id)
      return t
    },
    async createInWorktree(path, { branch, agent, create }) {
      assert.equal(create, true)
      trees.push({ path: '/isolated', branch })
      return this.create(path, agent, branch, '/isolated')
    },
    async moveToWorktree(id, path) {
      const t = chat.get(id)
      t.worktree = path === t.projectPath ? null : path
      t.awaitingWorktree = false
    },
    setMode(id, mode) { chat.get(id).mode = mode },
    setModel(id, model) { chat.get(id).model = model },
  }
  const stores = {
    threads,
    workspace: {
      openProjects: [{ path: project, isGit: true, vcs: 'git' }],
      agents: [{ id: 'claude', installed: true }, { id: 'codex', installed: true }, { id: 'opencode', installed: false }],
    },
    byId: id => ({
      providers: { offered: () => ['codex', 'claude', 'opencode', 'custom'] },
      models: { list: agent => [{ id: 'default' }, { id: agent + '-model' }] },
    })[id],
  }
  const mango = { chat, stores, workspace: { openProjects: () => [project, remote] },
    backend: { call: async cmd => { assert.equal(cmd, 'git_worktrees'); return trees } } }
  const live = { value: new Map() }
  const host = missionHost(mango, live)
  const m = { id: 'm', config: { agent: 'codex', model: 'codex-model', mode: 'ask', name: 'Search', project } }
  const task = { id: 'a', role: 'Lead', kind: 'plan' }
  return { host, live, mango, chat, threads, trees, sent, stopped, project, remote, m, task }
}

test('mission providers follow the CLI inventory, project location and host capabilities', () => {
  const { host, project, remote, mango, threads } = setup()
  assert.deepEqual(host.providers(project).map(p => p.id), ['codex', 'claude', 'custom'])
  assert.deepEqual(host.providers(remote).map(p => p.id), ['codex', 'claude', 'opencode'])
  assert.deepEqual(host.providers('/closed'), [])
  assert.equal(host.canWorktree(project), true)
  assert.equal(host.canWorktree(remote), false)
  delete mango.chat.stop
  assert.equal(missionHost(mango).canStop, false)
  delete threads.setMode
  assert.deepEqual(host.providers(project), [])
})

test('the browser preview cannot launch simulated assignments', () => {
  const { host, project } = setup()
  globalThis.window = {}
  try { assert.deepEqual(host.providers(project), []) }
  finally { delete globalThis.window }
})

test('fresh mission chats preserve the board tab and existing draft, even when Mango reuses blanks', async () => {
  const { host, project, m, task, threads, sent, chat } = setup()
  const draft = threads.create(project, 'claude')
  draft.draft = 'unsent'
  const before = structuredClone(draft)
  threads.show('board')
  task.chatId = (await host.create(m, task)).id
  assert.deepEqual(draft, before)
  assert.equal(threads.activePane.threadId, 'board')
  assert.deepEqual(threads.tabs, ['board', draft.id])
  assert.equal(chat.get(task.chatId).mode, 'plan')
  assert.equal(chat.get(task.chatId).model, 'codex-model')
  await host.send(m, task, 'Plan')
  await assert.rejects(host.send(m, task, 'Duplicate'), /fresh assignment/)
  assert.deepEqual(sent, [{ id: task.chatId, text: 'Plan' }])
  threads.create(project, 'claude', null, null, true)
  await assert.rejects(host.create(m, task), /protect its draft/)
})

test('permissions and provider selections are checked before dispatch', async () => {
  const { host, m, task, threads, chat, sent } = setup()
  await assert.rejects(host.create(m, { ...task, agent: 'other' }), /available/)
  await assert.rejects(host.create(m, { ...task, model: 'unknown' }), /unavailable/)
  task.kind = 'work'
  task.agent = 'claude'
  task.chatId = (await host.create(m, task)).id
  assert.equal(chat.get(task.chatId).mode, 'ask')
  assert.equal(chat.get(task.chatId).model, 'default')
  threads.setMode(task.chatId, 'auto')
  await assert.rejects(host.send(m, task, 'Edit'), /settings changed/)
  assert.deepEqual(sent, [])
  m.config.mode = 'plan'
  assert.equal(chat.get((await host.create(m, task)).id).mode, 'plan')
  m.config.mode = 'auto'
  await assert.rejects(host.create(m, task), /Ask or Plan/)
})

test('an opted-in mission shares a single verified Git worktree and fails closed on branch changes', async () => {
  const { host, m, task, chat, trees } = setup()
  m.config.worktree = true
  const lead = await host.create(m, task)
  m.worktreePath = lead.worktreePath
  const worker = await host.create(m, { ...task, kind: 'work', id: 'b' })
  assert.equal(trees.length, 1)
  assert.equal(m.worktreePath, '/isolated')
  assert.equal(chat.get(worker.id).worktree, m.worktreePath)
  trees[0].branch = 'unrelated'
  await assert.rejects(host.create(m, task), /branch has changed/)
})

test('snapshots separate native agents, measured usage, terminal replies and successful file edits', async () => {
  const { host, m, task, project, chat, threads, live, stopped } = setup()
  const root = chat.get((await host.create(m, task)).id)
  const child = threads.create(project, 'codex')
  child.parentId = root.id
  child.status = 'waiting'
  child.messages.push({ role: 'agent', parts: [{ type: 'tool', tool: 'write', target: 'file', status: 'ok' }] })
  root.status = 'running'
  root.messages.push({ role: 'user', parts: [] })
  assert.equal(host.snapshot(root.id).tokens, null)
  live.value.set(root.id, { input: 20, output: 2 })
  const snapshot = host.snapshot(root.id)
  assert.equal(snapshot.tokens, 22)
  assert.equal(snapshot.costUsd, null)
  assert.equal(snapshot.waiting, true)
  assert.equal(snapshot.children[0].id, child.id)
  assert.equal(snapshot.reply, null)
  host.stop(child.id)
  host.stop(root.id)
  assert.deepEqual(stopped, [root.id])
  root.status = child.status = 'working'
  root.messages.push({ id: 'r', role: 'agent', outcome: 'done', elapsedMs: 52, usage: { input: 21, output: 4, costUsd: 0 },
    parts: [{ type: 'text', text: 'Progress' }, { type: 'tool', tool: 'edit', target: 'failed', status: 'error' },
      { type: 'text', text: '{"result":"ok"}' }] })
  const done = host.snapshot(root.id)
  assert.deepEqual(done.files, ['file'])
  assert.equal(done.requests, 1)
  assert.equal(done.tokens, 25)
  assert.equal(done.costUsd, 0)
  assert.deepEqual(done.reply, { id: 'r', outcome: 'done', text: '{"result":"ok"}', elapsedMs: 52 })
})

test('checkout inspection catches unsaved edits, dirty starting points, conflicts and branch movement', async () => {
  const { host, mango, m, project } = setup()
  const status = { branch:'main', head:'first', files:[{ path:'mine' }] }
  mango.git = { status:async () => status }
  mango.stores.files = { open:{ tab:{ projectPath:project, dirty:true } } }
  m.runs = []
  assert.match(await host.checkWorkspace(m), /unsaved/)
  mango.stores.files.open.tab.dirty = false
  assert.match(await host.checkWorkspace(m), /Existing changes/)
  status.files = []
  assert.equal(await host.checkWorkspace(m), undefined)
  m.runs.push({ kind:'work' })
  status.files.push({ path:'team' })
  assert.equal(await host.checkWorkspace(m), undefined)
  status.files[0].conflicted = true
  assert.match(await host.checkWorkspace(m), /operation/)
  status.files = []
  status.head = 'second'
  assert.match(await host.checkWorkspace(m), /HEAD changed/)
})

test('mission diff review stops at the recorded reply and ignores later user follow-ups', () => {
  const part = target => ({ type:'tool', tool:'edit', status:'ok', target, diff:[{ kind:'add', text:'one' }] })
  const messages = [{ id:'first', role:'agent', parts:[part('terrain.scene')] },
    { id:'end', role:'agent', parts:[] }, { id:'later', role:'agent', parts:[part('other.scene')] }]
  const run = { role:'Designer', chatId:'chat', replyId:'end' }
  const files = missionChanges({ runs:[run] }, { get:() => ({ messages }) })
  assert.deepEqual(files.map(f => f.path), ['1 · Designer · terrain.scene'])
  messages[0].parts[0].diff[0].text = 'changed'
  assert.equal(files[0].lines[0].text,'one')
  assert.deepEqual(missionChanges({ runs:[run] }, { get:() => null }), [])
})

test('worktree dispatch protects buffers in both the project and linked checkout through send', async () => {
  const { host, mango, m, project, task, sent } = setup()
  m.config.worktree = true
  const buffer = { projectPath: project + '/src', dirty: true }
  mango.stores.files = { open: { buffer } }
  assert.match(await host.checkWorkspace(m), /unsaved/)
  buffer.dirty = false
  const chat = await host.create(m, task)
  task.chatId = chat.id
  m.worktreePath = chat.worktreePath
  buffer.projectPath = m.worktreePath
  buffer.saving = true
  assert.match(await host.checkWorkspace(m), /unsaved/)
  buffer.projectPath = '/sibling'
  assert.equal(await host.checkWorkspace(m), undefined)
  mango.stores.files.touching = (...paths) => {
    assert.deepEqual(paths, [project, m.worktreePath])
    return f => f === buffer
  }
  await assert.rejects(host.send(m, task, 'Plan'), /unsaved/)
  assert.equal(sent.length, 0)
})

test('stale status cannot authorize a dispatch and remote checkout roots keep their environment', async () => {
  const { host, mango, m, remote } = setup()
  m.config.project = remote
  m.runs = []
  mango.git = { status: async () => ({ root: '/dev', files: [], branch: 'main', head: 'a' }) }
  mango.stores.git = { repos: { [remote]: { error: 'Offline' } } }
  assert.match(await host.checkWorkspace(m), /refresh/)
  mango.stores.git.repos[remote].error = null
  assert.equal(await host.checkWorkspace(m), undefined)
  assert.equal(m.checkout, 'env://host/dev/dev')
})

test('checkout review loads working tree and staged diffs on demand for the mission worktree', async () => {
  const { mango, m } = setup()
  const requests = []
  m.worktreePath = '/isolated'
  mango.git = { status: async path => {
    assert.equal(path, m.worktreePath)
    return { files: [{ path: 'level', index: 'A', worktree: 'M' }, { path: 'shell', worktree: '?' }] }
  } }
  mango.backend.call = async (command, args) => {
    assert.equal(command, 'git_diff')
    requests.push(args)
    return 'header\n-removed\n+<new>'
  }
  const changes = await missionCheckoutChanges(m, mango)
  assert.equal(changes.length, 3)
  assert.deepEqual(requests, [])
  assert.deepEqual(await changes[1].load(), [
    { kind: 'context', text: 'header' }, { kind: 'del', text: 'removed' }, { kind: 'add', text: '<new>' },
  ])
  await changes[2].load()
  assert.deepEqual(requests, [
    { path: '/isolated', file: 'level', staged: true },
    { path: '/isolated', file: 'shell', staged: false },
  ])
})
