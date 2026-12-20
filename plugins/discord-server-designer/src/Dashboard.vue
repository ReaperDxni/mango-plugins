<script setup lang="ts">
import { labels as resourceLabels } from './resourceLabels'
import { downloadJson } from './download'
import { computed, nextTick, ref, watch } from 'vue'
import {
  PanelsTopLeft,
  Layers,
  History,
  ListChecks,
  Menu,
  ChevronDown,
  Plus,
  FolderOpen,
  Download,
  Upload,
  Undo2,
  Redo2,
  Orbit,
  Settings,
  Search,
  ChevronRight,
  Shield,
  Braces,
  CircleCheck,
  TriangleAlert,
  Folder,
  GripVertical,
  Ellipsis,
  LockKeyhole,
  X,
  PanelRight,
  Check,
  Copy,
  Trash2,
  Pencil,
  HardDrive,
  WifiOff,
  Hash,
  Files,
  PanelLeft,
  FileJson,
} from '@lucide/vue'
import BotManagement from './BotManagement.vue'
import { useBotManagement } from './useBotManagement'
import Administration from './Administration.vue'
import ServerComparison from './ServerComparison.vue'
import Finder from './Finder.vue'
import { sections, type Module, type Page } from './navigation'
import WorkspacePanel from './WorkspacePanel.vue'
import type { Workspace } from './workspace'
import SetupPicker from './SetupPicker.vue'
import { setup, styles, channelName, type Template, type NameStyle } from './setups'
import { create, type Storage } from './projects'
import {
  audio,
  format,
  InputError,
  legacyIssues,
  parse,
  resource,
  toLegacy,
  types,
  type Kind,
  type Config,
  type Category,
} from './model.ts'
import { accessNames, kinds, labels, scopes } from './icons'
import { duplicate, find, move, remove, warnings } from './structure.ts'
import { useEditor } from './editor'
import Checkpoints from './Checkpoints.vue'
import BulkChannels from './BulkChannels.vue'
import CategoryMatrix from './CategoryMatrix.vue'
import Inspector from './Inspector.vue'
import Banner from './Banner.vue'
import './design.css'

const props = defineProps<{ store: Storage; workspace?: Workspace }>()
const { active, current, config, projects, saving, error, invalid, persist, select, add, update, history, bind } = useEditor(
  props.store,
  props.workspace,
)
const admin = ref(false)
const comparing = ref(false)
const managing = ref(false)
const page = ref<Module>('Administration')
const finder = ref(false)
const communityDirty = ref(false)
const workspacePanel = ref<InstanceType<typeof WorkspacePanel>>()
const location = computed<Page>(() => admin.value ? comparing.value ? 'Compare server' : managing.value ? 'Bot Management' : page.value : tab.value === 'Roles' ? 'Roles'
  : inspecting.value && !id.value ? 'Server settings' : 'Server design')
async function openBotDestination(name: Module) {
  navigate(name)
  await nextTick()
  // The destination heading stays mounted while Administration reads project settings.
  if (location.value === name && document.activeElement === document.body)
    root.value?.querySelector<HTMLElement>('.admin .admin-stack > h1')?.focus()
}
function navigate(name: Page) {
  sidebar.value = false
  managing.value = name === 'Bot Management'
  comparing.value = name === 'Compare server'
  if (name === 'Compare server' || name === 'Bot Management') {
    admin.value = true
  } else if (name === 'Server design') {
    admin.value = false
    if (tab.value !== 'Structure' || !id.value) switchTab('Structure')
  } else if (name === 'Roles') {
    admin.value = false
    switchTab('Roles')
  } else if (name === 'Server settings') {
    admin.value = false
    choose('')
  } else {
    page.value = name
    admin.value = true
  }
}
function focusView(selector: string) {
  nextTick(() => {
    const target = root.value?.querySelector<HTMLElement>(selector)
    if (!target || modal.value) return
    if (target.matches('h1,h2')) target.tabIndex = -1
    target.focus()
  })
}
function openPage(name: Page) {
  navigate(name)
  if (name === 'Server settings') return
  if (!admin.value) {
    if (mobile.value) inspecting.value = false
    focusView('.heading h1')
  } else focusView(name === 'Compare server' ? '.comparison h2' : '.admin-view:not(.comparison) :is(h1,h2)')
}
function task(action:string) {
  if (action === 'Workspace') return workspacePanel.value?.show()
  // Keep the native dialog's return target mounted when leaving another page.
  if (admin.value || sidebar.value) {
    const buttons = root.value?.querySelectorAll<HTMLButtonElement>('.open-menu, .open-finder')
    Array.from(buttons ?? []).find(button => button.getClientRects().length)?.focus()
  }
  if (action === 'Add role') {
    navigate('Roles')
    show('role',action)
    return
  }
  navigate('Server design')
  if (action === 'Server preview') openPreview()
  else if (action === 'Add channel') newChannel(selection.value.category ?? categories.value[0])
  else if (action === 'Add category') show('category',action)
  else if (action === 'Edit JSON') openJSON()
  else show(action)
}
const visited = ref(false)
const drafts = new Map<string, import('./Administration.vue').Draft>()
const adminKey = computed(() => JSON.stringify([current.value?.id, current.value?.link?.root, current.value?.link?.path, current.value?.link?.legacy]))
const { visible: botVisible, result: botResult, original, botSamples, draft: botDraft, loading: botLoading, checking, switches, blocked,
  validation, edit, cancel, refresh, saving: botSaving, saveError: botError, saveStatus: botStatus, uncertain: botUncertain, save: saveBot,
} = useBotManagement(adminKey, props.workspace, () => current.value?.link, props.workspace?.saveBot.bind(props.workspace))
const accessNotice = computed(() => {
  const result = botResult.value
  if (botVisible.value || !result || result.state === 'ready' || (!botDraft.value && !botStatus.value)) return ''
  return result.state === 'not-enabled' ? 'Bot Management was disabled for this project.' : result.message
})
async function restoreAccessFocus() {
  const designer = root.value
  const project = adminKey.value
  await nextTick()
  if (!designer || designer !== root.value || project !== adminKey.value || document.activeElement !== document.body) return
  if (designer.querySelector('dialog[open]')) return
  const notice = designer.querySelector<HTMLElement>('.bot-withdrawn')
  const controls = designer.querySelectorAll<HTMLButtonElement>('.open-menu, .open-finder')
  const target = notice ?? Array.from(controls).find(button => button.getClientRects().length)
  target?.focus()
}
function closeFinder(reason: 'dismiss' | 'select') {
  finder.value = false
  // The dialog's native return target may have disappeared during a workspace check.
  if (reason === 'dismiss') void restoreAccessFocus()
}
watch([adminKey, accessNotice, botLoading, botSaving], ([project, message, loading, saving], [previous]) => {
  if (project !== previous || props.workspace?.active === false) return
  const notice = root.value?.querySelector<HTMLElement>('.bot-withdrawn')
  if (!notice?.contains(document.activeElement)) return
  // Move off a button before Vue disables it, even if the check takes several frames.
  if (!message) void restoreAccessFocus()
  else if (loading || saving) notice.focus()
})
watch([adminKey, botVisible], ([project, visible], [previous]) => {
  // Switching links also resets visibility. Leave focus to the new project in that case.
  if (project !== previous || visible || props.workspace?.active === false) return
  const onBotPage = managing.value && admin.value
  const focusedEntry = root.value?.querySelector('.admin-menu [aria-label="Bot Management"]:focus')
  if (onBotPage) navigate('Server design')
  if (onBotPage || focusedEntry) void restoreAccessFocus()
})
function pending(name: Page) {
  return name === 'Onboarding' && communityDirty.value || name === 'Bot Management' && !!botDraft.value
}
watch(adminKey, () => {
  if (managing.value) {
    managing.value = false
    admin.value = false
  }
  visited.value = admin.value && !comparing.value
  communityDirty.value = drafts.has(adminKey.value)
  finder.value = false
})
watch([admin, comparing, managing], ([active, comparison, bot]) => { if (active && !comparison && !bot) visited.value = true })
const id = ref('')
const tab = ref('Structure')
const sidebar = ref(false)
const inspecting = ref(true)
const folded = ref(new Set<string>())
const search = ref('')
const center = ref<HTMLElement>()
const dialog = ref<HTMLDialogElement>()
const writing = ref(false)
const modal = ref('')
watch(() => props.workspace?.active, active => {
  if (active === false) {
    modal.value = ''
    finder.value = managing.value = comparing.value = admin.value = visited.value = false
  }
}, { flush: 'sync' })
const title = ref('')
const name = ref('')
const serverName = ref('')
const template = ref<Template>('Empty')
const naming = ref<NameStyle>('Plain')
const blank = computed(() => !config.value.categories.length && !config.value.roles.length)
const applying = computed(() => modal.value === 'Setups' && blank.value)
const json = ref('')
const channelType = ref<Kind>('text')
const parent = ref('')
const legacy = ref(false)
const filename = ref('')
const notice = ref('')
const dragging = ref('')
const target = ref('')
const mobile = ref(false)
const selection = computed(() => find(config.value, id.value))
const categories = computed(() => config.value.categories)
const categoryOptions = computed(() => resourceLabels(categories.value))
const count = computed(() => categories.value.reduce((sum, c) => sum + c.channels.length, 0))
const issues = computed(() => warnings(config.value))
const blockers = computed(() => legacyIssues(config.value))
const output = computed(() => (legacy.value ? toLegacy(config.value) : format(config.value)))
const filtered = computed(() =>
  categories.value
    .map((c) => ({
      ...c,
      channels: c.channels.filter((ch) => (c.name + ' ' + ch.name).toLowerCase().includes(search.value.toLowerCase())),
    }))
    .filter((c) => !search.value || c.channels.length),
)
const file = ref<HTMLInputElement>()
let fileRequest = 0
const root = ref<HTMLElement>()

function quantity(n: number, word: string, plural = word + 's') {
  return n + ' ' + (n === 1 ? word : plural)
}
function switchTab(label: string) {
  tab.value = label
  center.value?.scrollTo(0,0)
  inspecting.value = false
  id.value = ''
}
function openJSON() {
  show('Configuration')
  json.value = format(config.value)
}
function openPreview() {
  sidebar.value = true
  focusView('nav.reveal input')
}
function dismissPanels() {
  sidebar.value = false
  inspecting.value = false
}
function duplicateProject() {
  add(create(current.value!.name.slice(0, 95) + ' copy', config.value))
  close()
}
function reset() {
  const cat = categories.value.find((c) => c.channels.some((ch) => ch.name === 'general'))
  id.value =
    cat?.channels.find((ch) => ch.name === 'general')?.id ??
    categories.value[0]?.channels[0]?.id ??
    categories.value[0]?.id ??
    ''
  search.value = ''
  folded.value.clear()
  tab.value = 'Structure'
  sidebar.value = false
  inspecting.value = !mobile.value
  center.value?.scrollTo(0, 0)
}
watch(() => current.value?.id, reset)
watch(
  () => current.value?.config,
  () => {
    if (['Setups', 'Checkpoints', 'Edit channels', 'Access matrix'].includes(modal.value)) close()
    if (id.value && !selection.value.item) id.value = ''
  },
)
function choose(key: string, reveal = false) {
  admin.value = false
  id.value = key
  tab.value = selection.value.role ? 'Roles' : 'Structure'
  inspecting.value = true
  sidebar.value = false
  if (reveal || mobile.value || !key) focusView('.inspector input')
  if (reveal) nextTick(() => center.value?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' }))
}
function show(mode: string, heading = mode) {
  error.value = ''
  notice.value = ''
  modal.value = mode
  title.value = heading
  name.value = ''
  serverName.value = ''
  channelType.value = 'text'
  json.value = ''
  template.value = mode === 'Setups' ? 'Gaming' : 'Empty'
  naming.value = mode === 'Setups' ? 'Emoji' : 'Plain'
  legacy.value = false
  filename.value = 'server-' + crypto.randomUUID() + '.json'
  dialog.value?.showModal()
  focusDialog()
}
function focusDialog() {
  nextTick(() => {
    const form = dialog.value
    const target = form?.querySelector<HTMLElement>('[autofocus]') ?? form?.querySelector<HTMLElement>('button')
    target?.focus()
  })
}
function close() {
  fileRequest++
  dialog.value?.close()
  if (document.activeElement === document.body) root.value?.focus()
  modal.value = ''
  error.value = ''
}
function openProject(key: string) {
  close()
  select(key)
}
function newChannel(c?: Category) {
  parent.value = c?.id ?? ''
  show('channel', 'Add channel')
}
function actions(key: string) {
  choose(key)
  show('actions', selection.value.item!.name)
}
function clone() {
  let key = ''
  if (update((d) => (key = duplicate(d, id.value)))) {
    close()
    choose(key, true)
  }
}
function changeType(kind: Kind) {
  const ch = selection.value.channel!
  if ((audio(kind) && ch.topic) || (!audio(kind) && ch.userLimit)) {
    show('type', 'Change channel type?')
    channelType.value = kind
  } else applyType(kind)
}
function applyType(kind: Kind) {
  return update((d) => {
    const ch = find(d, id.value).channel!
    ch.type = kind
    if (audio(kind)) delete ch.topic
    else delete ch.userLimit
  })
}
function applyConfig(next: Config) {
  if (update(draft => Object.assign(draft, next))) close()
}
function submit() {
  if (modal.value === 'Checkpoints' || modal.value === 'Edit channels' || modal.value === 'Access matrix') return
  try {
    const value = name.value.trim()
    const mode = modal.value
    if (applying.value) {
      const layout = setup(config.value.server.name, template.value, naming.value)
      if (!update(draft => {
        draft.categories = layout.categories
        draft.roles = layout.roles
      })) return
      reset()
      focusView('.heading h1')
    } else if (mode === 'New project' || mode === 'Setups') {
      add(create(value, setup(serverName.value.trim() || value, template.value, naming.value)))
      navigate('Server design')
    } else if (mode === 'Import configuration') {
      const parsed = parse(json.value, serverName.value.trim() || 'Imported server')
      add(create(value || parsed.server.name, parsed))
    } else if (mode === 'Configuration') {
      const parsed = parse(json.value, '', true)
      if (!update((d) => Object.assign(d, parsed))) return
    } else if (mode === 'delete') {
      if (!update((d) => remove(d, id.value))) return
      inspecting.value = false
    } else if (mode === 'type') {
      if (!applyType(channelType.value)) return
    } else if (['channel', 'role', 'category'].includes(mode)) {
      const item = resource(mode === 'channel' ? channelName(value, channelType.value, naming.value) : value)
      if (
        !update((d) => {
          if (mode === 'channel')
            d.categories.find((c) => c.id === parent.value)!.channels.push({ ...item, type: channelType.value })
          if (mode === 'category') d.categories.push({ ...item, access: 'standard', roles: [], channels: [] })
          if (mode === 'role') d.roles.push(item)
        })
      )
        return
      if (mode === 'channel') folded.value.delete(parent.value)
      choose(item.id, true)
    }
    close()
  } catch (e) {
    error.value = e instanceof InputError ? e.message : 'Enter a valid project name.'
  }
}
async function readFile() {
  const input = file.value!
  const request = ++fileRequest
  const selected = input.files?.[0]
  if (!selected) return
  input.value = ''
  error.value = ''
  json.value = ''
  if (selected.size > 1500000) {
    error.value = 'File exceeds the 1.5 MB import limit.'
    return
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await selected.arrayBuffer())
    if (fileRequest === request) json.value = text
  } catch {
    if (fileRequest === request) error.value = 'Cannot read this file. Select a UTF-8 JSON file.'
  }
}
function download() {
  downloadJson(legacy.value ? 'discord-legacy.json' : 'discord-server.json', output.value)
}
async function copy() {
  try {
    await navigator.clipboard.writeText(output.value)
    notice.value = 'JSON copied.'
  } catch {
    error.value = 'Clipboard unavailable. Select and copy the JSON below.'
  }
}
async function saveWorkspace() {
  if (writing.value) return
  const destination = filename.value
  writing.value = true
  error.value = notice.value = ''
  try {
    await props.workspace!.save(destination, output.value)
    if (filename.value === destination) {
      notice.value = 'Saved ' + destination
      filename.value = ''
    }
  } catch {
    if (filename.value === destination)
      error.value = 'Could not create the file. Check the active project and write access.'
  } finally {
    writing.value = false
  }
}
function keydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && !modal.value && !finder.value && !admin.value &&
      e.target instanceof HTMLElement && e.target.closest('.inspector, nav.reveal') && !e.target.closest('select')) {
    e.preventDefault()
    dismissPanels()
    focusView('.heading h1')
    return
  }
  if (modal.value || finder.value || (e.target instanceof HTMLElement && e.target.closest(
    'input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=reset]),textarea,select,dialog,[contenteditable]'
  ))) return
  if (e.key === '/' && !e.altKey && !e.metaKey && !e.ctrlKey) {
    e.preventDefault()
    finder.value = true
    return
  }
  if (admin.value) return
  if (e.key === 'Escape') {
    inspecting.value = false
    sidebar.value = false
  }
  if (!(e.metaKey || e.ctrlKey)) return
  if (e.key.toLowerCase() === 'z') {
    e.preventDefault()
    e.stopPropagation()
    history(e.shiftKey ? 'redo' : 'undo')
  }
}
function drop(key: string) {
  const origin = dragging.value
  dragging.value = target.value = ''
  if (!origin || origin === key) return
  const to = find(config.value, key)
  const from = find(config.value, origin)
  if (Boolean(from.role) !== Boolean(to.role)) return
  if (!from.item || !to.item) return
  const list = from.role ? config.value.roles : from.channel ? to.category!.channels : categories.value
  const index = list.findIndex((i) => i.id === (from.channel || from.role ? key : to.category!.id))
  if (update((d) => move(d, origin, to.category?.id ?? '', index < 0 ? list.length : index))) {
    if (to.category) folded.value.delete(to.category.id)
    choose(origin)
  }
}
function drag(key: string) {
  return {
    draggable: true,
    'data-drop': target.value === key && key !== dragging.value,
    onDragstart(e: DragEvent) {
      dragging.value = key
      e.dataTransfer?.setData('text/plain', key)
    },
    onDragover(e: DragEvent) {
      if (dragging.value) {
        e.preventDefault()
        target.value = key
      }
    },
    onDrop(e: DragEvent) {
      e.preventDefault()
      drop(key)
    },
    onDragend() {
      dragging.value = target.value = ''
    },
  }
}
watch(root, (el, _, onCleanup) => {
  if (!el) return
  const observer = new ResizeObserver(([entry]) => {
    const narrow = entry!.contentRect.width < 760
    if (narrow && !mobile.value) inspecting.value = false
    mobile.value = narrow
  })
  observer.observe(el)
  onCleanup(() => observer.disconnect())
})
</script>

<template>
  <div v-if="workspace?.active===false" class="dsd">
    <div class="bot-inactive" role="status">
      <FolderOpen />
      <h2>This project is inactive</h2>
      <p>Return to this tab’s project or open Discord Server Designer in the active project.</p>
    </div>
  </div>
  <div v-else ref="root" class="dsd" tabindex="-1" @keydown="keydown">
    <template v-if="current">
      <header class="line toolbar">
        <button class="open-menu" aria-label="Menu" @click="finder=true"><Menu />Menu</button>
        <div class="brand line">
          <span class="logo"><Layers /></span><b>Discord Server Designer</b>
        </div>
        <span class="vline" />
        <button class="project" title="Switch project" @click="show('Projects')">
          <FolderOpen /><span>{{ current.name }}</span
          ><ChevronDown />
        </button>
        <button title="New project" @click="show('New project')"><Plus /></button>
        <span class="space" />
        <button class="open-finder" aria-label="Find a task" @click="finder=true"><Search />Find a task<span class="space"/><kbd>/</kbd></button>
        <span class="space"/>
        <template v-if="!admin">
        <button title="Undo (Ctrl/⌘ Z)" :disabled="!active?.canUndo" @click="history('undo')"><Undo2 /></button>
        <button title="Redo (Ctrl/⌘ Shift Z)" :disabled="!active?.canRedo" @click="history('redo')"><Redo2 /></button>
        <span class="vline" />
        </template>
        <WorkspacePanel ref="workspacePanel" v-if="workspace" :key="current.id" :workspace="workspace" :current="current"
          :projects="projects" :saved="saving==='Saved locally'" :paused="!!modal"
          @changed="refresh(true)" @bind="bind" @select="select" @add="add"/>
        <template v-if="!admin">
        <button class="outline" title="Import configuration" @click="show('Import configuration')">
          <Upload /><span>Import</span>
        </button>
        <button class="primary" title="Export configuration" @click="show('Export configuration')">
          <Download /><span>Export</span>
        </button>
        </template>
      </header>
      <Finder v-if="finder" :config="config" :workspace="!!workspace" :current="location" :bot="botVisible" @close="closeFinder"
        @page="openPage" @select="choose($event,true)" @action="task"/>
      <div v-if="accessNotice" class="line alert bot-withdrawn" :class="{ verified: botStatus }" role="alert" tabindex="-1">
        <CircleCheck v-if="botStatus" />
        <TriangleAlert v-else />
        <div>
          <b v-if="botSaving">Checking save result…</b>
          <b v-else-if="botStatus">{{ botStatus }}</b>
          <b v-else-if="botUncertain">{{ botError }}</b>
          <b v-else>Bot settings were not saved.</b>
          <p>{{ accessNotice }}</p>
          <p v-if="botDraft && !botSaving">Your draft stays in this tab until you switch projects or close the tab.</p>
          <p v-if="botResult?.state==='not-enabled'">Restore access in discord-designer.json, then recheck.</p>
        </div>
        <div class="line">
          <button class="outline" :disabled="botLoading || botSaving" @click="refresh()">Recheck access</button>
          <button class="outline" :disabled="botLoading || botSaving" @click="cancel()">
            {{ botDraft ? 'Discard bot draft' : 'Dismiss' }}
          </button>
        </div>
      </div>
      <div v-if="error && !modal" class="line alert" role="alert">
        {{ error }}<button aria-label="Dismiss error" @click="error = ''"><X /></button>
      </div>
      <div v-if="saving === 'Not saved'" class="line alert" role="alert">
        Save failed. Another window may have changed this project. Export a copy before reloading.<button
          @click="persist"
        >
          Retry
        </button>
      </div>
      <div class="work-area">
        <div class="admin-menu scroll" role="navigation" aria-label="Designer navigation">
          <div class="server-card">
            <Banner />
            <div class="line"><Orbit /><b>{{ config.server.name }}</b></div>
          </div>
          <template v-for="group in sections(botVisible)" :key="group.label">
            <small>{{ group.label }}</small>
            <button v-for="item in group.items" :key="item.name" :aria-label="item.name"
              :aria-description="pending(item.name) ? 'Unsaved draft' : undefined"
              :aria-current="location===item.name?'page':undefined"
              @click="openPage(item.name)">
              <component :is="item.icon"/>{{ item.name }}<i v-if="pending(item.name)" title="Unsaved draft" aria-hidden="true"/>
            </button>
          </template>
        </div>
        <KeepAlive :key="'comparison-'+adminKey">
          <ServerComparison v-if="admin && comparing" :config="config" :workspace="workspace" :link="current.link"
            @edit="choose($event,true)"/>
        </KeepAlive>
        <BotManagement v-if="admin && managing && botVisible" :result="botResult" :original="original" :draft="botDraft" :loading="botLoading"
          :saving="botSaving" :save-error="botError" :save-status="botStatus" @save="saveBot"
          :validation="validation" @update:draft="edit" @cancel="cancel" @reload="refresh" @navigate="openBotDestination"/>
        <Administration v-if="visited" v-show="admin && !comparing && !managing"
          :checking="checking" :bot-samples="botSamples" :switches="switches" :blocked-reason="blocked" @refresh="refresh" :key="adminKey" :config="config" :workspace="workspace"
          :link="current.link" :drafts="drafts" :identity="adminKey" :progress-store="store.progress" v-model:page="page" @dirty="communityDirty=$event"/>
        <div v-show="!admin" class="design-view">
      <main>
        <nav v-if="sidebar" class="reveal">
          <div class="cover">
            <Banner />
            <button title="Server settings" @click="choose('')">
              <i><Orbit /></i><b>{{ config.server.name }}</b
              ><Settings />
            </button>
          </div>
          <div class="filter">
            <Search /><input
              v-model="search"
              aria-label="Search channels"
              placeholder="Search channels"
              type="search"
            />
          </div>
          <div class="scroll tree">
            <section v-for="c in filtered" :key="c.id">
              <div class="line">
                <button
                  :title="(folded.has(c.id) ? 'Expand ' : 'Collapse ') + c.name"
                  :aria-expanded="!folded.has(c.id)"
                  @click="folded.has(c.id) ? folded.delete(c.id) : folded.add(c.id)"
                >
                  <component :is="folded.has(c.id) ? ChevronRight : ChevronDown" />
                </button>
                <button
                  v-bind="drag(c.id)"
                  class="tree-title"
                  @click="choose(c.id, true)"
                  @contextmenu.prevent="actions(c.id)"
                >
                  <span>{{ c.name }}</span
                  ><LockKeyhole v-if="c.access === 'private'" />
                </button>
                <button :title="'Add channel to ' + c.name" @click="newChannel(c)"><Plus /></button>
              </div>
              <template v-if="!folded.has(c.id) || search">
                <button
                  v-for="ch in c.channels"
                  :key="ch.id"
                  v-bind="drag(ch.id)"
                  class="leaf"
                  :class="{ selected: id === ch.id }"
                  @click="choose(ch.id, true)"
                  @contextmenu.prevent="actions(ch.id)"
                >
                  <component :is="kinds[ch.type]" /><span>{{ ch.name }}</span> <span class="space" /><LockKeyhole
                    v-if="c.access === 'private'"
                  /><Settings v-else-if="id === ch.id" />
                </button>
              </template>
            </section>
            <p v-if="!filtered.length">{{ search ? 'No matching channels.' : 'Add a category to start.' }}</p>
          </div>
          <button class="bottom" @click="choose('')"><Settings />Server settings</button>
        </nav>
        <div class="board" :inert="mobile && (sidebar || inspecting)">
          <div class="line tabs">
            <button class="setup-trigger" aria-label="Setups" title="Setups" @click="show('Setups')"><PanelsTopLeft /><span>Setups</span></button>
            <button class="left-toggle" title="Show server preview" @click="openPreview"><PanelLeft />Preview</button>
            <button
              title="Edit configuration JSON"
              @click="openJSON"
            >
              <Braces /><span>JSON</span>
            </button>
            <span class="space" />
            <button
              class="valid"
              :class="{ warn: issues.length }"
              title="Validate configuration"
              @click="show('Validation results')"
            >
              <component :is="issues.length ? TriangleAlert : CircleCheck" />{{
                issues.length ? quantity(issues.length, 'warning') : 'Valid'
              }}
            </button>
            <button v-if="!inspecting" title="Show inspector" @click="inspecting = true; focusView('.inspector input')"><PanelRight /></button>
          </div>
          <div ref="center" class="scroll canvas">
            <div class="line heading">
              <div class="overview">
                <h1>{{ tab === 'Structure' ? 'Server structure' : 'Server roles' }}</h1>
                <div v-if="tab === 'Structure'" class="line stats">
                  <Folder />{{ quantity(categories.length, 'category', 'categories') }} <i /> <Hash />{{
                    quantity(count, 'channel')
                  }}
                  <i /> <Shield />{{ quantity(config.roles.length, 'role') }}
                </div>
              </div>
              <div class="line tools">
                <button @click="show('Checkpoints')"><History />Checkpoints</button>
                <button @click="show('Access matrix')"><Shield />Access matrix</button>
                <button v-if="tab==='Structure' && count" @click="show('Edit channels')"><ListChecks />Edit channels</button>
              </div>
              <span class="space" />
              <template v-if="tab==='Structure'">
                <button class="outline" @click="show('category', 'Add category')"><Plus />Add category</button>
                <button class="primary" v-if="categories.length" @click="newChannel(selection.category ?? categories[0])"><Plus />Add channel</button>
              </template>
              <button v-else class="primary" @click="show('role', 'Add role')"><Plus />Add role</button>
            </div>
            <template v-if="tab === 'Structure'">
              <section
                v-for="(c, i) in categories"
                :key="c.id"
                class="group"
                :style="{ '--folder': ['#ad96ff', '#6fafff', '#54d7bb', '#efa572'][i % 4] }"
              >
                <div
                  class="line group-title"
                  v-bind="drag(c.id)"
                  :class="{ selected: id === c.id }"
                  @contextmenu.prevent="actions(c.id)"
                >
                  <GripVertical class="grip" />
                  <button class="rowname" @click="choose(c.id)">
                    <Folder /><span>{{ c.name }}</span
                    ><small>{{ c.channels.length }}</small>
                  </button>
                  <button class="access" :class="c.access" title="Edit category access" @click="choose(c.id)">
                    <component :is="scopes[c.access]" />{{ accessNames[c.access] }}
                  </button>
                  <button :title="'Create channel in ' + c.name" @click="newChannel(c)"><Plus /></button>
                  <button :title="'Category actions for ' + c.name" @click="actions(c.id)"><Ellipsis /></button>
                </div>
                <div
                  class="line row"
                  v-for="ch in c.channels"
                  :key="ch.id"
                  :class="{ selected: id === ch.id }"
                  v-bind="drag(ch.id)"
                  @contextmenu.prevent="actions(ch.id)"
                >
                  <GripVertical class="grip" />
                  <button class="rowname" @click="choose(ch.id)">
                    <component :is="kinds[ch.type]" /><span>{{ ch.name }}</span>
                  </button>
                  <small v-if="id === ch.id" class="selected-access" :class="c.access">{{ accessNames[c.access] }}</small>
                  <button :title="'Channel actions for ' + ch.name" @click="actions(ch.id)"><Ellipsis /></button>
                </div>
              </section>
              <div v-if="!categories.length" class="blank-setup">
                <Layers /><h3>Your server has no categories yet</h3>
                <p v-if="blank">Choose a ready-made layout or add a category above.</p>
                <button v-if="blank" class="primary" @click="show('Setups')">Browse setups</button>
              </div>
            </template>
            <template v-else>
              <p>Drag to reorder custom roles. Select a role to rename it. Edit access presets in category settings.</p>
              <section class="group">
                <div
                  class="line row"
                  v-for="r in config.roles"
                  :key="r.id"
                  v-bind="drag(r.id)"
                  :class="{ selected: r.id === id }"
                  @contextmenu.prevent="actions(r.id)"
                >
                  <GripVertical class="grip" /><button class="rowname" @click="choose(r.id)">
                    <Shield />{{ r.name }}</button
                  ><button title="Role actions" @click="actions(r.id)"><Ellipsis /></button>
                </div>
                <div class="line row"><Shield />@everyone<span class="space" />Built-in role</div>
              </section>
            </template>
          </div>
        </div>
        <button
          class="scrim"
          v-if="sidebar || (mobile && inspecting)"
          title="Dismiss panel"
          @click="dismissPanels(); focusView('.heading h1')"
        />
        <Inspector
          v-if="inspecting"
          :key="current.id + ':' + id + ':' + invalid"
          :id="id"
          :config="config"
          :project="current.name"
          :update="update"
          @select="choose"
          @close="inspecting = false; focusView('.heading h1')"
          @duplicate="clone"
          @delete="show('delete', 'Delete resource?')"
          @type="changeType"
        />
      </main>
      <footer v-if="!admin" class="line">
        <WifiOff />Offline mode<span class="vline" /><HardDrive /><span role="status">{{ accessNotice && saving==='Saved locally' ? 'Layout saved locally' : saving }}</span>
        <span class="space" /><span class="line"><FileJson />Schema v1</span>
      </footer>
        </div>
      </div>
    </template>
    <p v-else>{{ error || 'Opening local projects…' }}</p>
    <dialog ref="dialog" :class="{ 'setup-dialog': modal === 'Setups' || modal === 'New project', 'bulk-dialog': modal === 'Edit channels' || modal === 'Access matrix' }" @cancel.prevent="close" :aria-label="title">
      <form v-if="modal" @submit.prevent="submit">
        <div class="line">
          <h2>{{ title }}</h2>
          <span class="space" /><button type="button" title="Close" @click="close"><X /></button>
        </div>
        <Checkpoints v-if="modal === 'Checkpoints' && current" :key="current.id" :project="current"
          :store="store.checkpoints" @restore="applyConfig" />
        <BulkChannels v-else-if="modal === 'Edit channels'" :config="config" @apply="applyConfig" @cancel="close" />
        <CategoryMatrix v-else-if="modal === 'Access matrix'" :config="config" />
        <template v-else-if="modal === 'Projects'">
          <button type="button" class="outline" v-for="p in projects" :key="p.id" @click="openProject(p.id)">
            <FolderOpen /><span>{{ p.name }}</span
            ><span class="space" /><small>{{ p.id.slice(0, 8) }}</small
            ><Check v-if="current?.id === p.id" />
          </button>
          <button
            type="button"
            @click="duplicateProject"
          >
            <Copy />Duplicate current project
          </button>
          <button type="button" class="primary" @click="show('New project')"><Plus />New project</button>
        </template>
        <template v-else-if="modal === 'New project' || modal === 'Setups'">
          <p v-if="applying">Apply a layout to {{ config.server.name }}. You can undo this in one step.</p>
          <p v-else-if="modal === 'Setups'">This setup creates a separate project. Your current layout stays unchanged.</p>
          <div v-if="!applying" class="setup-names">
            <label>Project name<input autofocus required v-model="name" maxlength="100" placeholder="My community" /></label>
            <label>Server name<input v-model="serverName" maxlength="100" :placeholder="name || 'Defaults to project name'" /></label>
          </div>
          <SetupPicker :apply="applying" v-model:template="template" v-model:naming="naming" />
          <button class="primary" :disabled="!applying && !name.trim()">{{ applying ? 'Apply setup' : 'Create project' }}</button>
        </template>
        <template v-else-if="modal === 'Import configuration' || modal === 'Configuration'">
          <template v-if="modal === 'Import configuration'">
            <p>Import version 1 or legacy JSON as a separate project. Legacy imports receive new IDs.</p>
            <input ref="file" aria-label="JSON file" type="file" accept=".json,application/json" @change="readFile" />
            <label>Project name (optional)<input v-model="name" maxlength="100" placeholder="Use server name" /></label>
            <label
              >Server name for legacy JSON<input v-model="serverName" maxlength="100" placeholder="Imported server"
            /></label>
          </template>
          <label
            >Configuration JSON<textarea
              class="code"
              spellcheck="false"
              :rows="modal === 'Configuration' ? 20 : 7"
              v-model="json"
              @input="fileRequest++"
              placeholder="Paste JSON here"
            />
          </label>
          <button class="primary" :disabled="!json.trim()">
            {{ modal === 'Configuration' ? 'Validate and apply' : 'Import project' }}
          </button>
        </template>
        <template v-else-if="modal === 'Export configuration'">
          <label
            >Format<select v-model="legacy" @change="notice = ''">
              <option :value="false">Version 1 JSON (complete)</option>
              <option :value="true">Legacy JSON</option>
            </select></label
          >
          <p v-if="legacy">
            Legacy JSON omits the server name and internal IDs. Reimport generates new IDs. Empty lists and default
            settings are implicit.
          </p>
          <div v-if="legacy && blockers.length" class="alert">
            Legacy export blocked. Use version 1 to keep these features.
            <ul>
              <li v-for="item in blockers" :key="item">{{ item }}</li>
            </ul>
          </div>
          <template v-else>
            <textarea class="code" aria-label="Export preview" readonly rows="9" :value="output" />
            <div class="line">
              <button type="button" class="outline" @click="copy"><Copy />Copy JSON</button>
              <button type="button" class="primary" @click="download"><Download />Download JSON</button>
            </div>
            <template v-if="workspace && filename">
              <p>Create {{ filename }} in {{ workspace.root }}</p>
              <button type="button" class="outline" :disabled="writing" @click="saveWorkspace">
                <Files />Save to workspace
              </button>
            </template>
            <p role="status" v-if="notice">{{ notice }}</p>
          </template>
        </template>
        <template v-else-if="modal === 'Validation results'">
          <div class="line valid"><CircleCheck />Version 1 structure and references are valid.</div>
          <p>{{ issues.length ? 'Review these warnings before exporting.' : 'No structural warnings.' }}</p>
          <p v-for="warning in issues" :key="warning">{{ warning }}</p>
          <p>
            Access presets describe intent. Effective permissions and live Discord requirements are outside this check.
          </p>
        </template>
        <template v-else-if="modal === 'actions'">
          <button type="button" @click="close"><Pencil />Edit settings</button>
          <button type="button" @click="clone"><Copy />Duplicate</button>
          <button type="button" class="danger" @click="show('delete', 'Delete resource?')"><Trash2 />Delete</button>
        </template>
        <template v-else-if="modal === 'delete'">
          <p>
            Remove {{ selection.item?.name
            }}{{
              selection.role ? ' and its category references' : selection.channel ? '' : ' and all its channels'
            }}
            from this local project?
          </p>
          <button class="danger outline">Delete from project</button>
        </template>
        <template v-else-if="modal === 'type'">
          <p>
            Changing to {{ labels[channelType] }} will remove the {{ audio(channelType) ? 'topic' : 'user limit' }}.
          </p>
          <button class="primary">Change type</button>
        </template>
        <template v-else-if="modal==='channel' && !categories.length">
          <p>Channels belong to a category. Create your first category to get started.</p>
          <button type="button" class="primary" @click="show('category','Add category')">Add category</button>
        </template>
        <template v-else>
          <label>Name<input autofocus required v-model="name" maxlength="100" /></label>
          <label v-if="modal==='channel'">Category<select v-model="parent" required>
            <option v-for="c in categoryOptions" :key="c.id" :value="c.id">{{ c.label }}</option>
          </select></label>
          <label v-if="modal === 'channel'"
            >Channel type<select v-model="channelType">
              <option v-for="t in types" :key="t" :value="t">{{ labels[t] }}</option>
            </select></label
          >
          <label v-if="modal === 'channel'">Channel style
            <select v-model="naming">
              <option v-for="item in styles" :key="item" :value="item">{{ item }} · {{ channelName(name.trim() || 'general', channelType, item) }}</option>
            </select>
          </label>
          <button class="primary" :disabled="!name.trim()">Create {{ modal }}</button>
        </template>
        <div role="alert" v-if="error" class="alert">{{ error }}</div>
      </form>
    </dialog>
  </div>
</template>
