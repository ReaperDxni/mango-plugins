<script setup lang="ts">
import { Languages, Link2, MessagesSquare } from '@lucide/vue'
import { chooseLanguage } from './locale'
import ChatPanel from './ChatPanel.vue'
import DiscordPanel from './DiscordPanel.vue'
import { prepareDesign } from './chatDesign'
import { illustrate } from './conceptArt'
import type { ChatPort } from './mangoChat'
import { snowflake, type Observation } from '../engine/core/observation.ts'
import { destination } from './administration'
import ServerStyles from './ServerStyles.vue'
import ExportLayout from './ExportLayout.vue'
import { computed, nextTick, ref, watch } from 'vue'
import {
  PanelsTopLeft, Paintbrush, WandSparkles, Palette,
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
import DesignStudio from './DesignStudio.vue'
import {type Studio} from './studio'
import {categoryAccess} from './categoryAccess'
import ChannelBuilder from './ChannelBuilder.vue'
import {setupIssues} from './setupIssues'
import { setup, type Template, type NameStyle } from './setups'
import { create, type Storage } from './projects'
import {
  audio,
  format,
  InputError,
  parse,
  resource,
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

const props = defineProps<{ store: Storage; workspace?: Workspace; chat?:ChatPort }>()
const { active, current, config, projects, saving, error, invalid, persist, select, add, update, history, bind } = useEditor(
  props.store,
  props.workspace,
)
const {locale,tr,warning:languageWarning}=chooseLanguage(props.store)
const discordId=ref('')
const comparison=ref<InstanceType<typeof ServerComparison>>()
watch(()=>current.value?.id,project=>{
  discordId.value=''
  if(!project)return
  try{
    const saved=props.store.recent('guild.'+project)
    if(saved&&snowflake.safeParse(saved).success)discordId.value=saved
  }catch{}
},{immediate:true,flush:'sync'})
function linkDiscord(value:string){
  if(!current.value||value&&!snowflake.safeParse(value).success)return
  try{
    props.store.remember(value,'guild.'+current.value.id)
    discordId.value=value
  }catch{error.value=tr('Could not save server link.')}
}
async function compareDiscord(source?:Observation){
  if(!source||discordId.value&&source.guildId!==discordId.value)return
  if(!discordId.value)linkDiscord(source.guildId)
  if(discordId.value!==source.guildId)return
  close()
  navigate('Compare server')
  await nextTick()
  comparison.value?.loadObservation(source)
}
function applyChat(result:ReturnType<typeof prepareDesign>){
  if(!active.value||!current.value||props.workspace?.active===false)return
  const job=props.chat?.state.value
  if(job?.snapshot&&job.snapshot!==JSON.stringify(current.value))return
  active.value.proposal(result.config,result.studio)
  props.chat?.reset()
  persist()
  close()
  navigate('Server design')
}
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
  const focusedEntry = root.value?.querySelector('.admin-menu [data-page="Bot Management"]:focus')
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
const styleCategory = ref('')
const modal = ref('')
watch(() => props.workspace?.active, active => {
  if (active === false) {
    if (modal.value) close()
    finder.value = managing.value = comparing.value = admin.value = visited.value = false
  }
}, { flush: 'sync' })
const title = ref('')
const name = ref('')
const serverName = ref('')
const template = ref<Template>('Empty')
const naming = ref<NameStyle>('Plain')
const builder = ref<InstanceType<typeof ChannelBuilder>>()
const request=computed(()=>props.chat?.state.value)
watch(current,project=>{if(props.chat&&project)props.chat.current=project},{immediate:true,flush:'sync'})
watch([request,()=>current.value?.id,()=>props.workspace?.active], ([job,project,available])=>{
  if(!job||!project||available===false||job.status==='waiting'||modal.value||finder.value)return
  if(job.auto&&job.actions&&job.snapshot===JSON.stringify(current.value)&&!admin.value&&saving.value==='Saved locally'){
    try{applyChat(prepareDesign(current.value!,job.actions,illustrate));return}catch{ /* Keep the reply for review. */ }
  }
  show('Mango chat')
},{immediate:true,flush:'post'})
function createChannels(parentId: string, type: Kind, names: string[]) {
  const channels = names.map(label => ({ ...resource(label), type }))
  if (!update(d => d.categories.find(c => c.id === parentId)!.channels.push(...channels))) return
  folded.value.delete(parentId)
  close()
  choose(channels[0]!.id, true)
}
const setupWarnings = computed(()=>setupIssues(config.value))
const blank = computed(() => !config.value.categories.length && !config.value.roles.length)
const applying = computed(() => modal.value === 'Setups' && blank.value)
const json = ref('')
const channelType = ref<Kind>('text')
const parent = ref('')
const dragging = ref('')
const target = ref('')
const mobile = ref(false)
const selection = computed(() => find(config.value, id.value))
const categories = computed(() => config.value.categories)
const count = computed(() => categories.value.reduce((sum, c) => sum + c.channels.length, 0))
const issues = computed(() => warnings(config.value))
const previewRole=ref('')
const savedTemplates = computed(()=>projects.value.filter(p=>p.template))
const templateId=ref('')
const userTemplate=computed(()=>savedTemplates.value.find(p=>p.id===templateId.value))
function saveDesign(data:Studio){
  try{active.value!.design(data);persist();close()}
  catch(e){error.value=(e as Error).message}
}
function saveTemplate(){
  const project={...create(name.value.trim(),config.value),studio:current.value!.studio,template:true}
  add(project,false)
  close()
}
const filtered = computed(() =>
  categories.value.filter(c=>!previewRole.value || categoryAccess(c, previewRole.value==='@everyone'?undefined:previewRole.value).status!=='Hidden')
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
  return n + ' ' + tr(n === 1 ? word : plural)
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
  add({...create(current.value!.name.slice(0, 95) + ' copy', config.value),studio:current.value!.studio})
  close()
}
function reset() {
  const cat = categories.value.find((c) => c.channels.some((ch) => ch.name === 'general'))
  id.value =
    cat?.channels.find((ch) => ch.name === 'general')?.id ??
    categories.value[0]?.channels[0]?.id ??
    categories.value[0]?.id ??
    ''
  previewRole.value = ''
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
    if (['Channel designs', 'Server styles', 'channel', 'Design studio', 'Setups', 'Checkpoints', 'Edit channels', 'Access matrix'].includes(modal.value)) close()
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
  styleCategory.value = mode === 'category style' ? id.value : ''
  modal.value = mode === 'category style' ? 'Server styles' : mode
  title.value = heading
  name.value = ''
  serverName.value = ''
  channelType.value = 'text'
  json.value = ''
  templateId.value=''
  template.value = mode === 'Setups' ? 'Gaming' : 'Empty'
  naming.value = mode === 'Setups' ? 'Emoji' : 'Plain'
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
  if(modal.value==='Mango chat' && request.value?.status==='draft')props.chat?.reset()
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
  if (modal.value === 'channel') return builder.value?.submit()
  if (['Mango chat','Link Discord','Export configuration','CC setup copy','Channel designs','Server styles','Design studio','Checkpoints','Edit channels','Access matrix'].includes(modal.value)) return
  try {
    const value = name.value.trim()
    const mode = modal.value
    if(mode==='Save template') return saveTemplate()
    if((mode==='New project'||mode==='Setups') && userTemplate.value){
      const source=userTemplate.value
      const server={...source.config.server,name:serverName.value.trim()||value}
      add({...create(value,{...source.config,server}),studio:source.studio})
      navigate('Server design')
    } else if (applying.value) {
      const layout = setup(config.value.server.name, template.value, naming.value, tr)
      if (!update(draft => {
        draft.categories = layout.categories
        draft.roles = layout.roles
      })) return
      reset()
      focusView('.heading h1')
    } else if (mode === 'New project' || mode === 'Setups') {
      add(create(value, setup(serverName.value.trim() || value, template.value, naming.value, tr)))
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
    } else if (mode==='role'||mode==='category') {
      const item=resource(value)
      if(!update(d=>{
        if(mode==='category')d.categories.push({...item,access:'standard',roles:[],channels:[]})
        else d.roles.push(item)
      }))return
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
function editSetupItem(key: string) {
  close()
  navigate('Server design')
  choose(key, true)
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
      <h2>{{ tr('This project is inactive') }}</h2>
      <p>{{ tr('Return to this tab’s project or open Discord Server Designer in the active project.') }}</p>
    </div>
  </div>
  <div v-else ref="root" class="dsd" :lang="locale" tabindex="-1" @keydown="keydown">
    <template v-if="current">
      <header class="line toolbar">
        <button class="open-menu" :aria-label="tr('Menu')" @click="finder=true"><Menu />{{ tr('Menu') }}</button>
        <div class="brand line">
          <span class="logo"><Layers /></span><b>Discord Server Designer</b>
        </div>
        <span class="vline" />
        <button class="project" :title="tr('Switch project')" @click="show('Projects')">
          <FolderOpen /><span>{{ current.name }}</span
          ><ChevronDown />
        </button>
        <button :title="tr('New project')" @click="show('New project')"><Plus /></button>
        <span class="space" />
        <button class="open-finder" :aria-label="tr('Find a task')" @click="finder=true"><Search />{{ tr('Find a task') }}<span class="space"/><kbd>/</kbd></button>
        <span class="space"/>
        <template v-if="!admin">
        <button :title="tr('Undo (Ctrl/⌘ Z)')" :disabled="!active?.canUndo" @click="history('undo')"><Undo2 /></button>
        <button :title="tr('Redo (Ctrl/⌘ Shift Z)')" :disabled="!active?.canRedo" @click="history('redo')"><Redo2 /></button>
        <span class="vline" />
        </template>
        <WorkspacePanel ref="workspacePanel" v-if="workspace" :key="current.id" :workspace="workspace" :current="current"
          :projects="projects" :saved="saving==='Saved locally'" :paused="!!modal"
          @changed="refresh(true)" @bind="bind" @select="select" @add="add"/>
        <template v-if="!admin">
        <button class="outline file-action" :title="tr('Import configuration')" @click="show('Import configuration')">
          <Upload /><span>{{ tr('Import') }}</span>
        </button>
        <button class="primary file-action" :title="tr('Export configuration')" @click="show('Export configuration')">
          <Download /><span>{{ tr('Export') }}</span>
        </button>
        </template>
      </header>
      <Finder v-if="finder" :config="config" :workspace="!!workspace" :current="location" :bot="botVisible" @close="closeFinder"
        @page="openPage" @select="choose($event,true)" @action="task"/>
      <div v-if="accessNotice" class="line alert bot-withdrawn" :class="{ verified: botStatus }" role="alert" tabindex="-1">
        <CircleCheck v-if="botStatus" />
        <TriangleAlert v-else />
        <div>
          <b v-if="botSaving">{{ tr('Checking save result…') }}</b>
          <b v-else-if="botStatus">{{ botStatus }}</b>
          <b v-else-if="botUncertain">{{ botError }}</b>
          <b v-else>{{ tr('Bot settings were not saved.') }}</b>
          <p>{{ accessNotice }}</p>
          <p v-if="botDraft && !botSaving">{{ tr('Your draft stays in this tab until you switch projects or close the tab.') }}</p>
          <p v-if="botResult?.state==='not-enabled'">{{ tr('Restore access in discord-designer.json, then recheck.') }}</p>
        </div>
        <div class="line">
          <button class="outline" :disabled="botLoading || botSaving" @click="refresh()">{{ tr('Recheck access') }}</button>
          <button class="outline" :disabled="botLoading || botSaving" @click="cancel()">
            {{ botDraft ? 'Discard bot draft' : 'Dismiss' }}
          </button>
        </div>
      </div>
      <div v-if="error && !modal" class="line alert" role="alert">
        {{ error }}<button :aria-label="tr('Dismiss error')" @click="error = ''"><X /></button>
      </div>
      <div v-if="saving === 'Not saved'" class="line alert" role="alert">
        {{ tr('Save failed. Another window may have changed this project. Export a copy before reloading.') }}<button
          @click="persist"
        >
          {{ tr('Retry') }}
        </button>
      </div>
      <div class="work-area">
        <div class="admin-menu scroll" role="navigation" :aria-label="tr('Designer navigation')">
          <div class="server-card">
            <img class="studio-banner" v-if="current.studio?.banner" :src="current.studio.banner" alt=""/><Banner v-else/>
            <div class="line"><img v-if="current.studio?.icon" :src="current.studio.icon" alt="" class="studio-icon"/><Orbit v-else/><b>{{ config.server.name }}</b></div>
          </div>
          <template v-for="group in sections(botVisible)" :key="group.label">
            <small>{{ tr(group.label) }}</small>
            <button v-for="item in group.items" :key="item.name" :data-page="item.name" :aria-label="tr(item.name)"
              :aria-description="pending(item.name) ? tr('Unsaved draft') : undefined"
              :aria-current="location===item.name?'page':undefined"
              @click="openPage(item.name)">
              <component :is="item.icon"/>{{ tr(item.name) }}<i v-if="pending(item.name)" :title="tr('Unsaved draft')" aria-hidden="true"/>
            </button>
          </template>
        </div>
        <KeepAlive :key="'comparison-'+adminKey">
          <ServerComparison ref="comparison" :guild="discordId" v-if="admin && comparing" :config="config" :workspace="workspace" :link="current.link"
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
            <img class="studio-banner" v-if="current.studio?.banner" :src="current.studio.banner" alt=""/><Banner v-else/>
            <button :title="tr('Server settings')" @click="choose('')">
              <i><img v-if="current.studio?.icon" :src="current.studio.icon" alt="" class="studio-icon"/><Orbit v-else/></i><b>{{ config.server.name }}</b
              ><Settings />
            </button>
          </div>
          <label class="preview-role">{{ tr('Preview as') }}<select v-model="previewRole">
            <option value="">{{ tr('All channels') }}</option><option value="@everyone">@everyone</option>
            <option v-for="r in config.roles" :key="r.id" :value="r.id">{{r.name}}</option>
          </select></label>
          <div class="filter">
            <Search /><input
              v-model="search"
              :aria-label="tr('Search channels')"
              :placeholder="tr('Search channels')"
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
            <p v-if="!filtered.length">{{ tr(search ? 'No matching channels.' : previewRole?'No visible channels.':'Add a category to start.') }}</p>
          </div>
          <button class="bottom" @click="choose('')"><Settings />{{ tr('Server settings') }}</button>
        </nav>
        <div class="board" :inert="mobile && (sidebar || inspecting)">
          <div class="line tabs">
            <button class="setup-trigger" :aria-label="tr('Setups')" :title="tr('Setups')" @click="show('Setups')"><PanelsTopLeft /><span>{{ tr('Setups') }}</span></button>
            <button class="setup-trigger" :aria-label="tr('Server styles')" :title="tr('Server styles')" @click="show('Server styles')"><Paintbrush /><span>{{ tr('Styles') }}</span></button>
            <button class="left-toggle" :title="tr('Show server preview')" @click="openPreview"><PanelLeft />{{ tr('Preview') }}</button>
            <button
              :title="tr('Edit configuration JSON')"
              @click="openJSON"
            >
              <Braces /><span>JSON</span>
            </button>
            <span class="space" />
            <button
              class="valid"
              :class="{ warn: issues.length }"
              :title="tr('Validate configuration')"
              @click="show('Validation results')"
            >
              <component :is="issues.length ? TriangleAlert : CircleCheck" />{{
                issues.length ? quantity(issues.length, 'warning') : tr('Valid')
              }}
            </button>
            <button v-if="!inspecting" :title="tr('Show inspector')" @click="inspecting = true; focusView('.inspector input')"><PanelRight /></button>
          </div>
          <div ref="center" class="scroll canvas">
            <div class="line heading">
              <div class="overview">
                <h1>{{ tr(tab === 'Structure' ? 'Server structure' : 'Server roles') }}</h1>
                <div v-if="tab === 'Structure'" class="line stats">
                  <Folder />{{ quantity(categories.length, 'category', 'categories') }} <i /> <Hash />{{
                    quantity(count, 'channel')
                  }}
                  <i /> <Shield />{{ quantity(config.roles.length, 'role') }}
                </div>
              </div>
              <div class="line tools">
                <button @click="show('Checkpoints')"><History />{{ tr('Checkpoints') }}</button>
                <button @click="show('Access matrix')"><Shield />{{ tr('Access matrix') }}</button>
                <button v-if="tab==='Structure' && count" @click="show('Edit channels')"><ListChecks />{{ tr('Edit channels') }}</button>
                <button v-if="tab==='Structure' && count" class="design-trigger" @click="show('Channel designs')"><WandSparkles />{{ tr('Channel designs') }}</button>
                <button @click="show('Design studio')"><Palette />{{ tr('Design studio') }}</button>
              </div>
              <span class="space" />
              <template v-if="tab==='Structure'">
                <button class="outline" @click="show('category', 'Add category')"><Plus />{{ tr('Add category') }}</button>
                <button class="primary" v-if="categories.length" @click="newChannel(selection.category ?? categories[0])"><Plus />{{ tr('Add channel') }}</button>
              </template>
              <button v-else class="primary" @click="show('role', 'Add role')"><Plus />{{ tr('Add role') }}</button>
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
                  <button class="access" :class="c.access" :title="tr('Edit category access')" @click="choose(c.id)">
                    <component :is="scopes[c.access]" />{{ tr(accessNames[c.access]) }}
                  </button>
                  <button :title="tr('Create channel in ') + c.name" @click="newChannel(c)"><Plus /></button>
                  <button :title="tr('Category actions for ') + c.name" @click="actions(c.id)"><Ellipsis /></button>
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
                  <small v-if="id === ch.id" class="selected-access" :class="c.access">{{ tr(accessNames[c.access]) }}</small>
                  <button :title="tr('Channel actions for ') + ch.name" @click="actions(ch.id)"><Ellipsis /></button>
                </div>
              </section>
              <div v-if="!categories.length" class="blank-setup">
                <Layers /><h3>{{ tr('Your server has no categories yet') }}</h3>
                <p v-if="blank">{{ tr('Choose a ready-made layout or add a category above.') }}</p>
                <button v-if="blank" class="primary" @click="show('Setups')">{{ tr('Browse setups') }}</button>
              </div>
            </template>
            <template v-else>
              <p>{{ tr('Drag to reorder custom roles. Select a role to rename it. Edit access presets in category settings.') }}</p>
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
                    <Shield :style="{color:current.studio?.roles.find(b=>b.id===r.id)?.color}" />{{ r.name }}</button
                  ><button :title="tr('Role actions')" @click="actions(r.id)"><Ellipsis /></button>
                </div>
                <div class="line row"><Shield />@everyone<span class="space" />{{ tr('Built-in role') }}</div>
              </section>
            </template>
          </div>
        </div>
        <button
          class="scrim"
          v-if="sidebar || (mobile && inspecting)"
          :title="tr('Dismiss panel')"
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
          @category-style="show('category style', 'Server styles')"
          @design="show('Channel designs')"
          @studio="show('Design studio')"
          @type="changeType"
        />
      </main>
        </div>
      </div>
      <footer class="line designer-foot">
        <button type="button" class="chat-link" :class="{ready:request}" :aria-label="tr('Mango chat')" @click="show('Mango chat')"><MessagesSquare/>{{tr('Mango chat')}}<i v-if="request"/></button>
        <button type="button" :class="{ready:discordId}" :aria-label="tr('Link Discord')" :title="discordId||tr('Link Discord')" @click="show('Link Discord')"><Link2/>Discord<Check v-if="discordId"/></button>
        <span class="space"/>
        <div v-if="!admin" class="line local-state">
          <span class="line offline"><WifiOff />{{ tr('Offline mode') }}<span class="vline" /></span><HardDrive /><span role="status">{{ tr(accessNotice && saving==='Saved locally' ? 'Layout saved locally' : saving) }}</span>
          <span class="line schema"><FileJson />Schema v1</span>
        </div>
        <span v-if="languageWarning" role="alert">{{tr('Language could not be saved.')}}</span>
        <label class="line language"><Languages/><select v-model="locale" :aria-label="tr('Language')"><option value="en">English</option><option value="de">Deutsch</option></select></label>
      </footer>
    </template>
    <p v-else>{{ tr(error || 'Opening local projects…') }}</p>
    <dialog ref="dialog" :class="{ 'export-dialog': ['Export configuration','CC setup copy'].includes(modal), 'setup-dialog': modal === 'Setups' || modal === 'New project', 'bulk-dialog': ['Edit channels','Access matrix','Channel designs','Server styles','Design studio','channel'].includes(modal) }" @cancel.prevent="close" :aria-label="tr(title)">
      <form v-if="modal" @submit.prevent="submit">
        <div class="line">
          <h2>{{ tr(title) }}</h2>
          <span class="space" /><button type="button" :title="tr('Close')" @click="close"><X /></button>
        </div>
        <ChatPanel v-if="modal==='Mango chat' && current" :project="current" :port="chat" @apply="applyChat" @close="close"/>
        <DiscordPanel v-else-if="modal==='Link Discord' && current" :key="current.id" :project="current.name" :linked="discordId" :workspace="workspace"
          :path="(destination(workspace,current.link)??'')+'observations/latest.observation.json'" @link="linkDiscord" @compare="compareDiscord"/>
        <DesignStudio v-else-if="modal==='Design studio' && current" :config="config" :initial="current.studio" :selected="id" @apply="saveDesign"/>
        <ServerStyles v-else-if="modal==='Server styles'" :config="config" :initial="styleCategory" :store="store.styles" @apply="applyConfig" />
        <Checkpoints v-else-if="modal === 'Checkpoints' && current" :key="current.id" :project="current"
          :store="store.checkpoints" @restore="applyConfig" />
        <BulkChannels :style-store="store.styles" v-else-if="modal === 'Edit channels' || modal==='Channel designs'" :designing="modal==='Channel designs'" :initial="selection.channel?.id" :config="config" @apply="applyConfig" @cancel="close" />
        <CategoryMatrix v-else-if="modal === 'Access matrix'" :config="config" @apply="applyConfig" />
        <template v-else-if="modal==='Save template'">
          <label>{{ tr('Template name') }}<input autofocus required v-model="name" maxlength="100"/></label>
          <p>{{ tr('Save a separate local project with this layout and design. You can edit it later from Projects.') }}</p>
          <button class="primary" :disabled="!name.trim()">{{ tr('Save as template') }}</button>
        </template>
        <template v-else-if="modal === 'Projects'">
          <button type="button" class="outline" v-for="p in projects" :key="p.id" @click="openProject(p.id)">
            <FolderOpen /><span>{{ p.name }}{{p.template?" · Template":""}}</span
            ><span class="space" /><small>{{ p.id.slice(0, 8) }}</small
            ><Check v-if="current?.id === p.id" />
          </button>
          <button
            type="button"
            @click="duplicateProject"
          >
            <Copy />{{ tr('Duplicate current project') }}
          </button>
          <button type="button" class="primary" @click="show('New project')"><Plus />{{ tr('New project') }}</button>
        </template>
        <template v-else-if="modal === 'New project' || modal === 'Setups'">
          <button v-if="modal==='Setups' && !blank" type="button" class="outline" @click="show('Save template')">{{ tr('Save current as template') }}</button>
          <label v-if="savedTemplates.length">{{ tr('Template source') }}<select v-model="templateId">
            <option value="">{{ tr('Built-in setups') }}</option>
            <option v-for="t in savedTemplates" :key="t.id" :value="t.id">{{t.name}}</option>
          </select></label>
          <p v-if="applying && !userTemplate">{{ tr('Apply a layout to') }} {{ config.server.name }}{{ tr('. You can undo this in one step.') }}</p>
          <p v-else-if="modal === 'Setups'">{{ tr('This setup creates a separate project. Your current layout stays unchanged.') }}</p>
          <div v-if="!applying || userTemplate" class="setup-names">
            <label>{{ tr('Project name') }}<input autofocus required v-model="name" maxlength="100" :placeholder="tr('My community')" /></label>
            <label>{{ tr('Server name') }}<input v-model="serverName" maxlength="100" :placeholder="name || 'Defaults to project name'" /></label>
          </div>
          <div v-if="userTemplate" class="setup-preview scroll">
            <div v-for="c in userTemplate.config.categories" :key="c.id"><b>{{c.name}}</b>
              <p v-for="ch in c.channels" :key="ch.id"># {{ch.name}}</p></div>
          </div>
          <SetupPicker v-else :apply="applying" v-model:template="template" v-model:naming="naming" />
          <button class="primary" :disabled="(!applying || !!userTemplate) && !name.trim()">{{ tr(applying && !userTemplate ? 'Apply setup' : 'Create project') }}</button>
        </template>
        <template v-else-if="modal === 'Import configuration' || modal === 'Configuration'">
          <template v-if="modal === 'Import configuration'">
            <p>{{ tr('Import version 1 or legacy JSON as a separate project. Legacy imports receive new IDs.') }}</p>
            <input ref="file" :aria-label="tr('JSON file')" type="file" accept=".json,application/json" @change="readFile" />
            <label>{{ tr('Project name (optional)') }}<input v-model="name" maxlength="100" :placeholder="tr('Use server name')" /></label>
            <label
              >{{ tr('Server name for legacy JSON') }}<input v-model="serverName" maxlength="100" :placeholder="tr('Imported server')"
            /></label>
          </template>
          <label
            >{{ tr('Configuration JSON') }}<textarea
              class="code"
              spellcheck="false"
              :rows="modal === 'Configuration' ? 20 : 7"
              v-model="json"
              @input="fileRequest++"
              :placeholder="tr('Paste JSON here')"
            />
          </label>
          <button class="primary" :disabled="!json.trim()">
            {{ tr(modal === 'Configuration' ? 'Validate and apply' : 'Import project') }}
          </button>
        </template>
        <ExportLayout v-else-if="modal === 'Export configuration' || modal === 'CC setup copy'"
          :config="config" :workspace="workspace" :start-with-copy="modal === 'CC setup copy'" @edit="editSetupItem" />
        <template v-else-if="modal === 'Validation results'">
          <div class="line valid"><CircleCheck />{{ tr('Version 1 structure and references are valid.') }}</div>
          <p>{{ tr(issues.length ? 'Review these warnings before exporting.' : 'No structural warnings.') }}</p>
          <p v-for="warning in issues" :key="warning">{{ warning }}</p>
          <p>
            {{ tr('Access presets describe intent. Effective permissions and live Discord requirements are outside this check.') }}
          </p>
        </template>
        <template v-else-if="modal === 'actions'">
          <button type="button" @click="close"><Pencil />{{ tr('Edit settings') }}</button>
          <button type="button" @click="clone"><Copy />{{ tr('Duplicate') }}</button>
          <button type="button" class="danger" @click="show('delete', 'Delete resource?')"><Trash2 />{{ tr('Delete') }}</button>
        </template>
        <template v-else-if="modal === 'delete'">
          <p>
            {{ tr('Remove') }} {{ selection.item?.name
            }}{{
              tr(selection.role ? ' and its category references' : selection.channel ? '' : ' and all its channels')
            }}
            {{ tr('from this local project?') }}
          </p>
          <button class="danger outline">{{ tr('Delete from project') }}</button>
        </template>
        <template v-else-if="modal === 'type'">
          <p>
            {{ tr('Changing to') }} {{ tr(labels[channelType]) }} {{ tr('will remove the') }} {{ tr(audio(channelType) ? 'topic' : 'user limit') }}.
          </p>
          <button class="primary">{{ tr('Change type') }}</button>
        </template>
        <template v-else-if="modal==='channel' && !categories.length">
          <p>{{ tr('Channels belong to a category. Create your first category to get started.') }}</p>
          <button type="button" class="primary" @click="show('category','Add category')">{{ tr('Add category') }}</button>
        </template>
        <ChannelBuilder :style-store="store.styles" v-else-if="modal==='channel'" ref="builder" :initial="parent" :config="config" @create="createChannels" />
        <template v-else>
          <label>Name<input autofocus required v-model="name" maxlength="100" /></label>
          <button class="primary" :disabled="!name.trim()">{{ tr('Create ' + modal) }}</button>
        </template>
        <button type="button" class="outline" v-if="modal === 'Validation results'" @click="show('CC setup copy')">
          <WandSparkles />{{ tr('Prepare CC copy') }}
        </button>
        <details v-if="modal === 'Validation results'" class="setup-notes">
          <summary :class="setupWarnings.length?'warn':'valid'">{{ tr('CC setup ·') }} {{ setupWarnings.length ? quantity(setupWarnings.length,'limitation') : tr('Compatible layout') }}</summary>
          <p>{{ tr('The CC creation command supports basic text and voice channels. JSON keeps your complete design. No server connection is made.') }}</p>
          <ul v-if="setupWarnings.length"><li v-for="(w,i) in setupWarnings" :key="i">{{w}}</li></ul>
        </details>
        <div role="alert" v-if="error"  class="alert">{{ error }}</div>
      </form>
    </dialog>
  </div>
</template>
