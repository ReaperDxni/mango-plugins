<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { Pencil, Upload, Download, GitCompare, LockKeyhole, Users, Shield, Hash, Folder, ChevronRight } from '@lucide/vue'
import { bindObservation, bindingLimit, compareObservation, inventory, parseBindings, parseObservation,
  type Bindings, type Observation } from '../engine/core/observation.ts'
import { snapshotByteLimit } from '../engine/core/snapshot.ts'
import { simulate } from '../engine/core/simulator.ts'
import { PermissionFlagsBits } from 'discord-api-types/v10'
import type { OfflinePlan, OfflineChange } from '../engine/core/reconcile.ts'
import { SetupError } from '../engine/core/errors.ts'
import type { Config } from './model'
import { destination } from './administration'
import type { Link, Workspace } from './workspace'
import { downloadJson } from './download'
import Banner from './Banner.vue'

const emit = defineEmits<{edit:[id:string]}>()
const props = defineProps<{config: Config; workspace?: Workspace; link?: Link}>()
const prefix = destination(props.workspace, props.link)
const filenames = shallowRef<string[]>()
const capturePattern = /^[a-zA-Z0-9_-]{1,64}\.observation\.json$/
async function browse() {
  error.value = ''
  if (filenames.value) { filenames.value = undefined; return }
  if (prefix === undefined || !props.workspace || busy.value) return
  busy.value = true
  try {
    const list = await props.workspace.list(prefix+'observations')
    filenames.value = list.filter(entry => !entry.isDir && capturePattern.test(entry.name)).map(entry => entry.name).sort()
  } catch { error.value = 'No observations folder available. Save a capture in the bot project first.' }
  finally { busy.value = false }
}
async function fromProject(name: string) {
  if (!props.workspace || prefix === undefined || busy.value || !capturePattern.test(name)) return
  busy.value = true
  try { openCapture(await props.workspace.read(prefix+'observations/'+name)) }
  catch (e) { error.value = message(e) }
  finally { busy.value = false }
}
const capture = shallowRef<Observation>()
const links = shallowRef<Bindings['links']>([])
const plan = shallowRef<OfflinePlan>()
const error = ref('')
const warning = ref('')
const busy = ref(false)
const reviewing = ref(false)
const demo = ref(false)
const filter = ref('')
const file = ref<HTMLInputElement>()
const pairs = ref<HTMLInputElement>()
const editing = ref('')
const items = computed(() => capture.value && inventory(props.config, capture.value))
const categories = computed(() => items.value?.observed.filter(item => item.kind === 'category').length ?? 0)
const selected = computed(() => new Map(links.value.map(link => [link.resourceId, link.discordId])))
const used = computed(() => new Set(selected.value.values()))
const available = computed(() => items.value?.observed.filter(item => !item.managed) ?? [])
const byId = computed(() => new Map(items.value?.observed.map(item => [item.id, item])))
function describe(id: string) {
  const item = byId.value.get(id)
  if (!item) return 'Unavailable'
  return (item.parent ? byId.value.get(item.parent)?.name + ' / ' : '') + item.name + ' · ' + id
}
const rows = computed(() => (items.value?.draft ?? []).map(item => {
  const parent = item.parent && selected.value.get(item.parent)
  const matches = available.value.filter(other => other.name === item.name && other.kind === item.kind &&
    other.parent === parent && !used.value.has(other.id))
  const link = selected.value.get(item.id)
  return { ...item, link, suggestion: !link && matches.length === 1 ? matches[0]?.id : undefined }
}).filter(item => (item.name+' '+item.kind+' '+item.id).toLowerCase().includes(filter.value.toLowerCase().trim())))
function displayValue(change: OfflineChange, value: unknown): string {
  if (typeof value === 'string') return value
  if (change.action === 'move') return (value as {name:string} | null)?.name ?? 'No category'
  if (change.action === 'reorder' && Array.isArray(value)) {
    return value.map(id => items.value?.draft.find(item => item.id === id)?.name ?? id).join(' → ')
  }
  if (change.action === 'permissions' && Array.isArray(value)) {
    const permissions = (mask: string) => {
      const flags = BigInt(mask)
      const names = Object.entries(PermissionFlagsBits).filter(([,bit]) => (bit & flags) !== 0n)
      const unknown = flags & ~names.reduce((sum,[,bit]) => sum | bit, 0n)
      return [...names.map(([key])=>key.replace(/([a-z])([A-Z])/g,'$1 $2')), ...(unknown ? [String(unknown)] : [])].join(', ')
    }
    return value.map(rule => {
      const label = rule.id === 'offline-guild' ? '@everyone' : rule.id === 'offline-bot' ? 'Bot' :
        byId.value.get(rule.id)?.name ?? rule.id
      const allow = permissions(rule.allow)
      const deny = permissions(rule.deny)
      return [label,allow && 'Allow '+allow,deny && 'Deny '+deny].filter(Boolean).join(' · ')
    }).join('\n') || 'No channel overrides'
  }
  if (change.action === 'create' && value === null) return 'No linked item'
  return JSON.stringify(value,null,2)
}
function bindings(): Bindings {
  return { version: 1, kind: 'discord-bindings', guildId: capture.value!.guildId, links: links.value }
}
function select(resourceId: string, discordId: string) {
  const next = links.value.filter(pair => pair.resourceId !== resourceId)
  if (discordId) next.push({resourceId, discordId})
  editing.value = ''
  links.value = next
}
function message(e: unknown) {
  return e instanceof SetupError ? e.message : 'Unable to compare this file. Check its format and encoding.'
}
let revision = 0
watch([capture, links, () => props.config], async () => {
  const current = ++revision
  plan.value = undefined
  warning.value = ''
  if (!capture.value) return
  try {
    const next = await compareObservation(props.config, capture.value, bindings())
    if (current === revision) plan.value = next
  } catch (e) { if (current === revision) warning.value = message(e) }
})
function replace(source?: Observation, initial: Bindings['links'] = [], sample = false) {
  error.value = editing.value = filter.value = ''
  filenames.value = undefined
  demo.value = sample
  capture.value = source
  links.value = initial
  reviewing.value = !!source && !sample
}
function openCapture(source: string) {
  const next = parseObservation(source)
  const keep = !demo.value && capture.value?.guildId === next.guildId
  replace(next, keep ? links.value : [])
}
async function load(input: HTMLInputElement, mapping = false) {
  const picked = input.files?.[0]
  input.value = ''
  if (!picked || busy.value) return
  busy.value = true
  error.value = ''
  try {
    if (picked.size > (mapping ? bindingLimit : snapshotByteLimit)) throw new SetupError('File exceeds the size limit.')
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await picked.arrayBuffer())
    if (mapping) {
      const proposed = parseBindings(text)
      bindObservation(props.config, capture.value!, proposed)
      links.value = proposed.links
      reviewing.value = true
    } else openCapture(text)
  } catch (e) {
    error.value = message(e)
  } finally { busy.value = false }
}
async function example() {
  busy.value = true
  try {
    const { state } = await simulate(props.config)
    const resources = [...state.roles, ...state.channels]
    const ids = new Map(resources.map((item, index) => [item.id, String(100000000000000001n+BigInt(index))]))
    const initial = resources.map(item => ({ resourceId:item.resourceId!, discordId:ids.get(item.id)! }))
    for (const item of resources) {
      item.id = ids.get(item.id)!
      delete item.resourceId
    }
    for (const ch of state.channels) {
      if (ch.parent_id) ch.parent_id = ids.get(ch.parent_id)!
      for (const rule of ch.permission_overwrites ?? []) rule.id = ids.get(rule.id) ?? rule.id
    }
    const channel = state.channels.find(c => c.parent_id)
    if (channel) channel.name = channel.name === 'old-lobby' ? 'old-chat' : 'old-lobby'
    const extraId = '100000000000000999'
    if (state.channels.length < 500) state.channels.push({ id:extraId, name:'archive', type:0, permission_overwrites:[] })
    replace({ version:1, kind:'discord-observation', guildId:'100000000000000000', name:props.config.server.name,
      approximateMembers:128, capturedAt:new Date().toISOString(), state }, initial, true)
  } catch (e) { error.value = message(e) }
  finally { busy.value = false }
}
</script>

<template>
  <div class="admin-view comparison">
    <div class="scroll admin-body">
      <div class="admin-stack">
        <div class="line admin-actions">
          <h2 class="line"><GitCompare/>Compare server</h2><span class="space"/>
          <button v-if="capture" class="outline" :disabled="busy" @click="replace()">Clear</button>
          <button v-if="prefix!==undefined" class="outline" :disabled="busy" @click="browse"><Folder/>Project captures</button>
          <button class="primary" :disabled="busy" @click="file?.click()"><Upload/>Load capture</button>
          <input ref="file" type="file" hidden accept=".json" aria-label="Discord capture" @change="load(file!)"/>
        </div>
        <p v-if="error" class="warn" role="alert">{{ error }}{{ capture ? ' Previous comparison retained.' : '' }}</p>
        <div v-if="filenames" class="admin-box">
          <h3>Project captures</h3>
          <p v-if="!filenames.length">No captures found in observations/.</p>
          <button v-for="name in filenames" :key="name" class="outline" :disabled="busy" @click="fromProject(name)">{{ name }}</button>
        </div>
        <div v-if="!capture" class="admin-box">
          <h3><LockKeyhole/>Read-only comparison</h3>
          <p>Load a capture made by your bot to compare roles, channels and permission rules with the current draft. The Designer stays offline.</p>
          <p>After authorization, run this in the bot project with your test server ID and an unused file name.</p>
          <code class="admin-message">npm run observe -- &lt;server-id&gt; before</code>
          <p>Open <b>observations/before.observation.json</b> from your project or load the file from this device. Keep your bot token out of Mango.</p>
          <button class="outline" :disabled="busy" @click="example">Try an example</button>
        </div>
        <template v-else>
          <div class="admin-intro">
            <Banner/>
            <small>{{ demo ? 'Example · Fictional data' : 'Saved capture · Read only' }}</small>
            <h1>{{ capture.name }}</h1>
            <div class="line">
              <span v-if="capture.approximateMembers!==null"><Users/>~{{ capture.approximateMembers }} members</span>
              <span><Shield/>{{ capture.state.roles.length }} roles</span><span><Folder/>{{ categories }} categories</span>
              <span><Hash/>{{ capture.state.channels.length-categories }} channels</span>
            </div>
          </div>
          <p>{{ demo ? 'Example only' : 'Server '+capture.guildId }} · {{ new Date(capture.capturedAt).toLocaleString() }} · Draft <b>{{ config.server.name }}</b></p>
          <div class="admin-box">
            <div class="line admin-actions">
              <h3>{{ links.length }} of {{ items?.draft.length }} draft items linked</h3><span class="space"/>
              <button class="outline" @click="reviewing=!reviewing">{{ reviewing ? 'Show comparison' : 'Review links' }}<ChevronRight/></button>
            </div>
            <p v-if="warning" class="warn" role="alert">{{ warning }}</p>
            <template v-if="reviewing">
              <p>Check IDs before linking. Choose a category first for channel suggestions. Unlinked items may appear as new or conflicting. Export links before leaving this project.</p>
              <div v-if="!demo" class="line admin-actions">
                <button class="outline" :disabled="busy" @click="pairs?.click()"><Upload/>Load links</button>
                <input ref="pairs" type="file" hidden accept=".json" aria-label="Server links" @change="load(pairs!,true)"/>
                <button class="outline" :disabled="!links.length || !plan || busy"
                  @click="downloadJson('server.bindings.json',JSON.stringify(bindings(),null,2))"><Download/>Export links</button>
              </div>
              <button v-if="warning && links.length" class="outline" @click="links=[]">Reset links</button>
              <input v-model="filter" type="search" aria-label="Filter draft items" placeholder="Find a role, category or channel"/>
              <div class="link-list scroll">
                <div v-for="row in rows" :key="row.id" class="match">
                  <div><small>{{ row.kind }} · {{ row.id }}</small><br/><b>{{ row.name }}</b></div>
                  <select v-if="editing===row.id" :aria-label="'Match '+row.name" :value="row.link ?? ''"
                    @change="select(row.id,($event.target as HTMLSelectElement).value)">
                    <option value="">Unlinked</option>
                    <option v-for="opt in available.filter(i=>i.kind===row.kind && (!used.has(i.id) || i.id===row.link))"
                      :key="opt.id" :value="opt.id">{{ describe(opt.id) }}</option>
                  </select>
                  <div v-else>
                    <p v-if="row.link || row.suggestion">{{ row.link ? 'Linked' : 'Suggested' }} · {{ describe(row.link ?? row.suggestion!) }}</p>
                    <div class="line">
                      <button v-if="row.suggestion" class="accept" :aria-label="'Link '+row.name" @click="select(row.id,row.suggestion)">Link</button>
                      <button v-if="row.link" @click="select(row.id,'')">Unlink</button>
                      <button @click="editing=row.id">Choose</button>
                    </div>
                  </div>
                </div>
              </div>
            </template>
          </div>
          <template v-if="plan && !reviewing">
            <p v-if="links.length!==items?.draft.length" class="warn">Partial comparison. Check unlinked identities before interpreting the results.</p>
            <div class="admin-box">
              <h3>Differences · {{ plan.changes.length }}</h3>
              <p>From the saved capture to your draft. No changes will be sent to Discord.</p>
              <details v-for="change in plan.changes" :key="change.action+'/'+change.kind+'/'+change.resourceId">
                <summary><b class="change-action">{{ change.action }}</b> · {{ change.kind }} · {{ change.name }}
                  <small v-if="change.risk!=='low'" :class="{warn:change.risk==='blocked'}">{{ change.risk }}</small>
                </summary>
                <p>{{ change.reason }}</p>
                <div class="admin-grid">
                  <div v-for="(value,label) in {Captured:change.before,Draft:change.after}" :key="label">
                    <small>{{ label }}</small><pre class="admin-message">{{ displayValue(change,value) }}</pre>
                  </div>
                </div>
                <button v-if="change.kind!=='capacity'" class="outline" @click="emit('edit',change.resourceId)">
                  <Pencil/>Open in editor
                </button>
              </details>
            </div>
            <div class="admin-box">
              <h3>Preserved · {{ plan.unmanaged.length }}</h3>
              <p>Unlinked items and integration roles stay on the server.</p>
              <div v-for="item in plan.unmanaged" :key="item.id">{{ item.kind }} · {{ item.name }} <small>{{ item.id }}</small></div>
            </div>
          </template>
        </template>
      </div>
    </div>
  </div>
</template>

<style>
.dsd .comparison .change-action {display:inline-block;text-transform:capitalize;color:var(--lav)}
.dsd .comparison summary small {text-transform:uppercase;letter-spacing:1px;margin-left:12px}
.dsd .comparison .match {display:grid;grid-template-columns: minmax(0,1fr) minmax(0,1.5fr);align-items:center;gap:12px;padding:12px 0;border-top:1px solid var(--edge)}
.dsd .comparison .link-list {max-height:46vh}
.dsd .comparison button.accept {color:var(--good)}
.dsd .comparison .admin-message {max-height:190px;overflow:auto;overflow-wrap:anywhere;white-space:pre-wrap}
.dsd .comparison .admin-grid>div {min-width:0}
.dsd .comparison .admin-message,.dsd .comparison .match {user-select:text}
@container admin (max-width:500px) {
  .dsd .comparison .match {grid-template-columns:minmax(0,1fr);gap:4px}
}
</style>
