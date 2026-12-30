<script setup lang="ts">
import { useLocale } from './locale'
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { Pencil, Upload, Download, GitCompare, LockKeyhole, Users, Shield, Hash, Folder, ChevronRight } from '@lucide/vue'
import { prepareObservation, bindObservation, bindingLimit, compareObservation, inventory, parseBindings, parseObservation,
  type Bindings, type Observation } from '../engine/core/observation.ts'
import { snapshotByteLimit } from '../engine/core/snapshot.ts'
import { simulate } from '../engine/core/simulator.ts'
import { OverwriteType, PermissionFlagsBits } from 'discord-api-types/v10'
import { rehearse, type OfflinePlan, type OfflineChange } from '../engine/core/reconcile.ts'
import { SetupError } from '../engine/core/errors.ts'
import type { Config } from './model'
import { destination } from './administration'
import type { Link, Workspace } from './workspace'
import { buildComparisonReport } from './comparisonReport'
import { downloadJson, downloadText } from './download'
import { filterChanges, type ComparisonFilters } from './comparisonFilters'
import { reviewLinks, confirmSuggestions } from './comparisonLinks'
import { packageReview } from './reviewPackage'
import Banner from './Banner.vue'

const tr = useLocale()
const emit = defineEmits<{edit:[id:string]}>()
const props = defineProps<{config: Config; guild?:string; workspace?: Workspace; link?: Link}>()
const prefix = destination(props.workspace, props.link)
const panel = ref<HTMLElement>()
const feedback = ref('')
const candidate = ref('')
const expanded = ref(0)
function focusAfter(selector: string) {
  nextTick(() => panel.value?.querySelector<HTMLElement>(selector)?.focus())
}
function reviewStart() {
  focusAfter('.outdated-link button, .link-tools input')
}
function toggleReview() {
  reviewing.value = !reviewing.value
  feedback.value = ''
  if (reviewing.value) reviewStart()
  else focusAfter('.differences-heading')
}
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
  finally { busy.value = false; focusAfter('.browse') }
}
async function fromProject(name: string) {
  if (!props.workspace || prefix === undefined || busy.value || !capturePattern.test(name)) return
  busy.value = true
  try { openCapture(await props.workspace.read(prefix+'observations/'+name)) }
  catch (e) { error.value = message(e); focusAfter('.load-error') }
  finally { busy.value = false }
}
const capture = shallowRef<Observation>()
const links = shallowRef<Bindings['links']>([])
const plan = shallowRef<OfflinePlan>()
const trial=shallowRef<Awaited<ReturnType<typeof rehearse>>>()
const trialError=ref('')
watch(plan,()=>{trial.value=undefined;trialError.value=''})
async function runTrial(){
  const original=plan.value
  if(!capture.value || !original || original.blocked) return
  try {
    const result=await rehearse(props.config,prepareObservation(props.config,capture.value,bindings()))
    if(original===plan.value) trial.value=result
  } catch {
    if(original===plan.value) trialError.value='Could not rehearse this plan. Check the links and permissions.'
  }
}
function exportTrial(){
  if(!trial.value) return
  downloadJson('rehearsal.snapshot.json',JSON.stringify({version:1,kind:'offline-snapshot',state:trial.value.state},null,2))
}
const emptyFilters = {kind:'', action:'', query:''} as const
const filters = ref<ComparisonFilters>({...emptyFilters})
function resetFilters() { filters.value = {...emptyFilters} }
const differences = computed(() => filterChanges(plan.value?.changes ?? [], filters.value))
watch(plan, next => {
  if (!next) return
  const { kind, action } = filters.value
  if (kind && !differences.value.byKind[kind]) filters.value.kind = ''
  if (action && !differences.value.byAction[action]) filters.value.action = ''
})
const error = ref('')
const warning = ref('')
const busy = ref(false)
const reviewing = ref(false)
const report = shallowRef<ReturnType<typeof buildComparisonReport>>()
const format = ref<'markdown' | 'json'>('markdown')
function toggleReport() {
  if (report.value) {
    report.value = undefined
    focusAfter('.preview-toggle')
  } else if (plan.value && items.value) {
    format.value = 'markdown'
    report.value = buildComparisonReport(plan.value, review.value, items.value)
    focusAfter('.report-preview select')
  }
}
watch([plan, reviewing], () => { report.value = undefined; expanded.value = 0 })
const demo = ref(false)
const filter = ref('')
const file = ref<HTMLInputElement>()
const pairs = ref<HTMLInputElement>()
const editing = ref('')
const items = computed(() => capture.value && inventory(props.config, capture.value))
const categories = computed(() => items.value?.observed.filter(item => item.kind === 'category').length ?? 0)
const review = computed(() => reviewLinks(items.value, links.value))
const stale = computed(() => review.value.stale)
const used = computed(() => new Set(links.value.map(pair => pair.discordId)))
const pending = ref<Bindings['links']>([])
// Hide the row being edited from batch confirmation until the user cancels or commits.
const selected = computed(() => pending.value.filter(pair => pair.resourceId !== editing.value))
watch([review, filter, reviewing], () => {
  pending.value = []
  editing.value = ''
})
function confirmSelected() {
  error.value = ''
  const next = confirmSuggestions(items.value, links.value, selected.value)
  feedback.value = 'Links confirmed · ' + (next.length - links.value.length)
  links.value = next
  reviewStart()
}
const available = computed(() => items.value?.observed.filter(item => !item.managed) ?? [])
const byId = computed(() => new Map(items.value?.observed.map(item => [item.id, item])))
function capturedName(id: string) {
  const item = byId.value.get(id)
  if (!item) return 'Unavailable'
  return (item.parent ? byId.value.get(item.parent)?.name + ' / ' : '') + item.name
}
function describe(id: string) {
  return capturedName(id) + ' · ' + id
}
const groups = computed(() => {
  const query = filter.value.trim().toLowerCase()
  return [
    { title: 'Open', rows: review.value.open },
    { title: 'Confirmed', rows: review.value.confirmed },
  ].map(group => ({
    title: group.title,
    rows: group.rows.filter(item => (item.name+' '+item.kind+' '+item.id).toLowerCase().includes(query)),
  }))
})
const duplicateNames = computed(() => {
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const { name } of items.value?.draft ?? []) {
    if (seen.has(name)) repeated.add(name)
    seen.add(name)
  }
  return repeated
})
function choose(id: string, linked?: string) {
  editing.value = id
  candidate.value = linked ?? ''
  focusAfter('.match select')
}
function cancelChoice() {
  const id = editing.value
  editing.value = ''
  focusAfter(`[data-choose="${id}"]`)
}
const draftRoles = computed(() => new Map(props.config.roles.map(role => [role.id, role.name])))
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
    // Draft dependencies list the parent first, then custom roles in overwrite order.
    const roles = value === change.after ? change.dependsOn.filter(id => draftRoles.value.has(id)) : []
    let index = 0
    return value.map(rule => {
      const draftId = rule.type === OverwriteType.Role && rule.id !== 'offline-guild' ? roles[index++] : undefined
      const role = byId.value.get(rule.id)
      const label = rule.id === 'offline-guild' ? '@everyone' : rule.id === 'offline-bot' ? 'Bot' :
        draftId ? draftRoles.value.get(draftId) + ' · ' + (role ? role.id : 'Draft ID ' + draftId) :
        role ? role.name + ' · ' + role.id : rule.id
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
function canReview(change:OfflineChange){
  if(demo.value||!props.guild||props.guild!==capture.value?.guildId||plan.value?.blocked||!['rename','settings'].includes(change.action))return false
  if(plan.value?.changes.some(c=>c.resourceId===change.resourceId&&c.action==='move'))return false
  const row=items.value?.draft.find(r=>r.id===change.resourceId)
  return row&&(!row.parent||links.value.some(p=>p.resourceId===row.parent))&&links.value.some(p=>p.resourceId===row.id)
}
function exportReview(change:OfflineChange){
  if(!canReview(change))return
  const document=packageReview(props.config,bindings(),change.resourceId)
  downloadJson('discord-review.json',JSON.stringify(document,null,2)+'\n')
}
function select(resourceId: string, discordId: string) {
  if (editing.value === resourceId && (links.value.find(pair => pair.resourceId === resourceId)?.discordId ?? '') === discordId) {
    cancelChoice()
    return
  }
  error.value = ''
  const next = links.value.filter(pair => pair.resourceId !== resourceId)
  if (discordId) next.push({resourceId, discordId})
  const outdated = stale.value.some(pair => pair.resourceId === resourceId)
  const name = items.value?.draft.find(item => item.id === resourceId)?.name ?? resourceId
  feedback.value = discordId ? 'Linked ' + name + ' to ' + discordId : 'Unlinked ' + name
  editing.value = ''
  links.value = next
  if (outdated) reviewStart()
  else focusAfter(`[data-choose="${resourceId}"]`)
}
function message(e: unknown) {
  return e instanceof SetupError ? e.message : 'Unable to compare this file. Check its format and encoding.'
}
let revision = 0
watch([capture, links, () => props.config], async () => {
  const current = ++revision
  plan.value = undefined
  warning.value = ''
  if (!capture.value || stale.value.length) return
  try {
    const next = await compareObservation(props.config, capture.value, bindings())
    if (current === revision) plan.value = next
  } catch (e) { if (current === revision) warning.value = message(e) }
})
function replace(source?: Observation, initial: Bindings['links'] = [], sample = false) {
  feedback.value = error.value = editing.value = filter.value = ''
  resetFilters()
  filenames.value = undefined
  demo.value = sample
  capture.value = source
  links.value = initial
  reviewing.value = !!source && !sample
  if (reviewing.value) reviewStart()
  else focusAfter(source ? '.review-toggle' : '.load-capture')
}
function openCapture(source: string) {
  loadObservation(parseObservation(source))
}
defineExpose({loadObservation})
watch(()=>props.guild,guild=>{if(guild&&capture.value?.guildId!==guild)replace()})
function loadObservation(next:Observation) {
  if(props.guild&&props.guild!==next.guildId) throw new SetupError('This capture belongs to another server.')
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
      feedback.value = 'Links loaded · ' + proposed.links.length
      reviewStart()
    } else openCapture(text)
  } catch (e) {
    error.value = message(e)
    focusAfter('.load-error')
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
  } catch (e) { error.value = message(e); focusAfter('.load-error') }
  finally { busy.value = false }
}
</script>

<template>
  <div ref="panel" class="admin-view comparison">
    <div class="scroll admin-body">
      <div class="admin-stack">
        <div class="line admin-actions">
          <h2 class="line"><GitCompare/>{{ tr('Compare server') }}</h2><span class="space"/>
          <button v-if="capture" class="outline" :disabled="busy" @click="replace()">{{ tr('Clear') }}</button>
          <button v-if="prefix!==undefined" class="outline browse" :aria-expanded="!!filenames" :disabled="busy" @click="browse"><Folder/>{{ tr('Project captures') }}</button>
          <button class="primary load-capture" :disabled="busy" @click="file?.click()"><Upload/>{{ tr('Load capture') }}</button>
          <input ref="file" type="file" hidden accept=".json" :aria-label="tr('Discord capture')" @change="load(file!)"/>
        </div>
        <p v-if="error" tabindex="-1" class="warn load-error" role="alert">{{ tr(error) }}{{ capture ? ' Previous comparison retained.' : '' }}</p>
        <div v-if="filenames" class="admin-box">
          <h3>{{ tr('Project captures') }}</h3>
          <p v-if="!filenames.length">{{ tr('No captures found in observations/.') }}</p>
          <button v-for="name in filenames" :key="name" class="outline" :disabled="busy" @click="fromProject(name)">{{ name }}</button>
        </div>
        <div v-if="!capture" class="admin-box">
          <h3><LockKeyhole/>{{ tr('Read-only comparison') }}</h3>
          <p>{{ tr('Load a capture made by your bot to compare roles, channels and permission rules with the current draft. The Designer stays offline.') }}</p>
          <p>{{ tr('After authorization, run this in the bot project with your test server ID and an unused file name.') }}</p>
          <p>{{ tr('With the optional Discord operator, load latest.observation.json from its private state folder. The operator runs separately.') }}</p>
          <code class="admin-message">npm run observe -- &lt;server-id&gt; before</code>
          <p>{{ tr('Open') }} <b>observations/before.observation.json</b> {{ tr('from your project or load the file from this device. Keep your bot token out of Mango.') }}</p>
          <button class="outline" :disabled="busy" @click="example">{{ tr('Try an example') }}</button>
        </div>
        <template v-else>
          <div class="admin-intro">
            <Banner/>
            <small>{{ tr(demo ? 'Example · Fictional data' : 'Saved capture · Read only') }}</small>
            <h1>{{ capture.name }}</h1>
            <div class="line">
              <span v-if="capture.approximateMembers!==null"><Users/>~{{ capture.approximateMembers }} {{ tr('members') }}</span>
              <span><Shield/>{{ capture.state.roles.length }} {{ tr(capture.state.roles.length === 1 ? 'role' : 'roles') }}</span><span><Folder/>{{ categories }} {{ tr(categories === 1 ? 'category' : 'categories') }}</span>
              <span><Hash/>{{ capture.state.channels.length-categories }} {{ tr(capture.state.channels.length-categories === 1 ? 'channel' : 'channels') }}</span>
            </div>
          </div>
          <p>{{ demo ? tr('Example only') : 'Server '+capture.guildId }} · {{ new Date(capture.capturedAt).toLocaleString() }} {{ tr('· Draft') }} <b>{{ config.server.name }}</b></p>
          <div class="admin-box">
            <div class="line admin-actions">
              <h3>{{ links.length - stale.length }} {{ tr('of') }} {{ items?.draft.length }} {{ tr('draft items linked') }}</h3><span class="space"/>
              <button v-if="plan && !reviewing" class="outline preview-toggle" :aria-expanded="!!report" :disabled="busy" @click="toggleReport">
                {{ tr(report ? 'Close preview' : 'Preview report') }}
              </button>
              <button class="outline review-toggle" :aria-expanded="reviewing" :disabled="reviewing && stale.length > 0" @click="toggleReview">{{ tr(reviewing ? 'Show comparison' : 'Review links') }}<ChevronRight/></button>
            </div>
            <section v-if="report && plan && !reviewing" class="report-preview" @keydown.esc.stop.prevent="toggleReport">
              <div class="line admin-actions">
                <h3>{{ tr('Comparison report') }}</h3><span class="space"/>
                <select v-model="format" :aria-label="tr('Report format')">
                  <option value="markdown">Markdown</option>
                  <option value="json">JSON</option>
                </select>
              </div>
              <p>{{ tr('Includes all differences, regardless of filters. Keep resource names and IDs private. Channel topics and member details are omitted.') }}</p>
              <textarea :key="format" class="code" readonly :aria-label="tr('Report preview')" :value="report[format]" />
              <button v-if="format==='markdown'" class="primary" :disabled="busy"
                @click="downloadText('server-comparison.md',report.markdown,'text/markdown;charset=utf-8')"><Download/>{{ tr('Download Markdown') }}</button>
              <button v-else class="primary" :disabled="busy"
                @click="downloadJson('server-comparison.json',report.json)"><Download/>{{ tr('Download JSON') }}</button>
            </section>
            <p v-if="stale.length" class="warn" role="alert">
              {{ reviewing ? 'Unlink outdated items to compare and export again.' : 'Open Review links to fix outdated links.' }}
            </p>
            <p v-else-if="warning" class="warn" role="alert">{{ warning }}</p>
            <template v-if="reviewing">
              <div v-if="stale.length" class="outdated">
                <h3>{{ tr('Outdated links ·') }} {{ stale.length }}</h3>
                <div v-for="pair in stale" :key="pair.resourceId" class="outdated-link">
                  <div>
                    <b>{{ pair.reason }}</b>
                    <p>{{ tr('Draft ·') }} {{ pair.draftName && pair.draftName + ' · ' }}{{ pair.resourceId }}</p>
                    <p>Discord · {{ pair.capturedName && pair.capturedName + ' · ' }}{{ pair.discordId }}</p>
                  </div>
                  <button class="outline" :aria-label="'Unlink draft '+pair.resourceId+' from Discord '+pair.discordId"
                    @click="select(pair.resourceId,'')">{{ tr('Unlink') }}</button>
                </div>
              </div>
              <p>{{ tr('Check IDs and select unique suggestions to confirm together. Link categories first for channel suggestions. Use Choose for ambiguous matches. Unlinked items may appear as new or conflicting. Export links before leaving this project.') }}</p>
              <div v-if="!demo" class="line admin-actions">
                <button class="outline" :disabled="busy" @click="pairs?.click()"><Upload/>{{ tr('Load links') }}</button>
                <input ref="pairs" type="file" hidden accept=".json" :aria-label="tr('Server links')" @change="load(pairs!,true)"/>
                <button class="outline" :disabled="!links.length || !plan || busy"
                  @click="downloadJson('server.bindings.json',JSON.stringify(bindings(),null,2))"><Download/>{{ tr('Export links') }}</button>
              </div>
              <button v-if="warning && links.length" class="outline" @click="links=[]; reviewStart()">{{ tr('Reset links') }}</button>
              <div class="line admin-actions link-tools">
                <input v-model="filter" type="search" :aria-label="tr('Filter draft items')" :placeholder="tr('Find a role, category or channel')"/>
                <button class="primary" :disabled="busy || !selected.length" @click="confirmSelected">{{ tr('Confirm selected (') }}{{ selected.length }})</button>
              </div>
              <p role="status" class="valid">{{ feedback }}</p>
              <div class="link-list scroll">
                <div v-for="group in groups" :key="group.title">
                  <h3>{{ tr(group.title) }} · {{ group.rows.length }}</h3>
                  <div v-for="row in group.rows" :key="row.id" class="match">
                    <div class="line">
                      <input v-if="row.suggestion && editing!==row.id" v-model="pending" type="checkbox"
                        :aria-label="'Select '+row.name+' · '+row.id+' for '+row.suggestion"
                        :value="{resourceId:row.id, discordId:row.suggestion}"/>
                      <div><small>{{ row.kind }} · {{ row.id }}</small><br/><b>{{ row.name }}</b></div>
                    </div>
                    <div v-if="editing===row.id" class="manual-match" @keydown.esc.stop.prevent="cancelChoice">
                      <select :aria-label="'Match '+row.name+' · '+row.id" v-model="candidate"
                        :aria-description="tr('Use arrow keys to review, Enter to confirm or Escape to cancel.')"
                        @keydown.enter.prevent="select(row.id,candidate)">
                        <option value="">{{ tr('Unlinked') }}</option>
                        <option v-for="opt in available.filter(i=>i.kind===row.kind && (!used.has(i.id) || i.id===row.link))"
                          :key="opt.id" :value="opt.id">{{ opt.id }} · {{ capturedName(opt.id) }}</option>
                      </select>
                      <p v-if="candidate" aria-live="polite">{{ describe(candidate) }}</p>
                      <small>{{ tr('Arrow keys to review · Enter to confirm · Esc to cancel') }}</small>
                      <button class="primary" :aria-label="'Confirm match for '+row.name+' · '+row.id" @click="select(row.id,candidate)">{{ tr('Confirm') }}</button>
                      <button :aria-label="'Cancel matching '+row.name+' · '+row.id" @click="cancelChoice">{{ tr('Cancel') }}</button>
                    </div>
                    <div v-else>
                      <p v-if="row.link || row.suggestion">{{ tr(row.link ? 'Linked' : 'Suggested') }} · {{ describe(row.link ?? row.suggestion!) }}</p>
                      <div class="line">
                        <button v-if="row.suggestion" class="accept" :aria-label="'Link '+row.name+(duplicateNames.has(row.name) ? ' · '+row.id : '')" :aria-description="describe(row.suggestion)" @click="select(row.id,row.suggestion)">{{ tr('Link') }}</button>
                        <button v-if="row.link" :aria-label="'Unlink '+row.name+' · '+row.id+' from Discord '+row.link" @click="select(row.id,'')">{{ tr('Unlink') }}</button>
                        <button :data-choose="row.id" :aria-label="'Choose match for '+row.name+' · '+row.id" @click="choose(row.id,row.link)">{{ tr('Choose') }}</button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </template>
          </div>
          <template v-if="plan && !reviewing">
            <p v-if="links.length!==items?.draft.length" class="warn">{{ tr('Partial comparison. Check unlinked identities before interpreting the results.') }}</p>
            <div class="admin-box">
              <h3 tabindex="-1" class="differences-heading">{{ tr('Differences ·') }} {{ plan.changes.length }}</h3>
              <p>{{ tr('From the saved capture to your draft. No changes will be sent to Discord.') }}</p>
              <div class="line admin-actions">
                <button class="outline" :disabled="plan.blocked" @click="runTrial">{{ tr('Rehearse changes') }}</button>
                <button class="outline" v-if="trial" @click="exportTrial">{{ tr('Export simulated snapshot') }}</button>
              </div>
              <p v-if="trial" class="valid">{{ tr('Applied') }} {{trial.plan.changes.length}} {{ tr('changes to a copy. Second pass ·') }} {{trial.remaining}} {{ tr('differences.') }}</p>
              <p class="warn" v-if="trialError">{{trialError}}</p>
              <p v-if="!differences.total">{{ tr('No differences found.') }}</p>
              <template v-else>
                <div class="difference-filters">
                  <label>{{ tr('Search differences') }}
                    <input type="search" v-model="filters.query" :placeholder="tr('Name, resource ID or reason')"/>
                  </label>
                  <label>{{ tr('Resource type') }}
                    <select v-model="filters.kind">
                      <option value="">{{ tr('All types') }}</option>
                      <option v-for="(count,kind) in differences.byKind" :key="kind" :value="kind">{{ tr(kind) }} ({{ count.total }})</option>
                    </select>
                  </label>
                  <label>{{ tr('Change type') }}
                    <select v-model="filters.action">
                      <option value="">{{ tr('All changes') }}</option>
                      <option v-for="(count,action) in differences.byAction" :key="action" :value="action">{{ tr(action) }} ({{ count.total }})</option>
                    </select>
                  </label>
                </div>
                <div class="difference-counts line">
                  <strong role="status">{{ differences.matched }} {{ tr('of') }} {{ differences.total }} {{ tr('shown') }}</strong>
                  <template v-for="(count,action) in differences.byAction" :key="action">
                    <span v-if="count.matched">{{ tr(action) }} · {{ count.matched }}</span>
                  </template>
                  <button class="outline" :disabled="!filters.kind && !filters.action && !filters.query" @click="resetFilters(); focusAfter('.difference-filters input')">{{ tr('Reset filters') }}</button>
                </div>
                <p v-if="!differences.matched">{{ tr('No differences match these filters.') }}</p>
              </template>
              <details v-for="change in differences.changes" @toggle="expanded=panel?.querySelectorAll('details[open]').length ?? 0" :key="change.action+'/'+change.kind+'/'+change.resourceId">
                <summary :aria-description="change.resourceId"><b class="change-action">{{ tr(change.action) }}</b> · {{ tr(change.kind) }} · {{ change.name }}
                  <small v-if="change.risk!=='low'" :class="{warn:change.risk==='blocked'}">{{ tr(change.risk) }}</small>
                </summary>
                <p>{{ tr(change.reason) }}</p>
                <div class="admin-grid">
                  <div v-for="(value,label) in {Captured:change.before,Draft:change.after}" :key="label">
                    <small>{{ tr(label) }}</small><pre class="admin-message">{{ displayValue(change,value) }}</pre>
                  </div>
                </div>
                <section v-if="canReview(change)" class="review-transfer">
                  <h3>{{tr('Operator review')}}</h3>
                  <p>{{tr('Includes this resource, IDs and explicit channel settings such as the topic. Review all changes for this target in the separate operator.')}}</p>
                  <button class="outline" @click="exportReview(change)"><Download/>{{tr('Export for operator')}}</button>
                  <code>npm run operator -- review {{guild}} discord-review.json</code>
                </section>
                <button v-if="change.kind!=='capacity'" class="outline"
                  :aria-label="expanded>1 ? 'Open in editor · '+change.action+' · '+change.name+' · '+change.resourceId : undefined"
                  :aria-description="change.name+' · '+change.resourceId" @click="emit('edit',change.resourceId)">
                  <Pencil/>{{ tr('Open in editor') }}
                </button>
              </details>
            </div>
            <div class="admin-box">
              <h3>{{ tr('Preserved ·') }} {{ plan.unmanaged.length }}</h3>
              <p>{{ tr('Unlinked items and integration roles stay on the server.') }}</p>
              <div v-for="item in plan.unmanaged" :key="item.id">{{ item.kind }} · {{ item.name }} <small>{{ item.id }}</small></div>
            </div>
          </template>
        </template>
      </div>
    </div>
  </div>
</template>

<style>
.dsd .report-preview {display:grid;grid-template-columns:minmax(0,1fr);gap:10px;border-top:1px solid var(--edge);padding-top:14px}
.dsd .report-preview :is(button,select) {width:auto;justify-self:start}
.dsd .report-preview textarea.code {width:100%;height:clamp(210px,36vh,440px);resize:vertical;white-space:pre-wrap;overflow-wrap:anywhere}
.dsd .difference-filters {display:grid;grid-template-columns:1.6fr 1fr 1fr;gap:12px}
.dsd .difference-filters label {display:grid;gap:6px;min-width:0;font-size:12px;color:var(--muted)}
.dsd .difference-filters :is(input,select) {min-width:0;width:100%}
.dsd .comparison .difference-counts {flex-wrap:wrap;gap:8px;font-size:13px}
.dsd .difference-counts span {background:var(--tint);color:var(--lav);border-radius:8px;padding:4px 8px;text-transform:capitalize}
.dsd .difference-counts button {margin-left:auto}
@container admin (max-width:640px) {
  .dsd .difference-filters {grid-template-columns:minmax(0,1fr)}
}
.dsd .comparison .change-action {display:inline-block;text-transform:capitalize;color:var(--lav)}
.dsd .comparison summary small {text-transform:uppercase;letter-spacing:1px;margin-left:12px}
.dsd .comparison .match {display:grid;grid-template-columns: minmax(0,1fr) minmax(0,1.5fr);align-items:center;gap:12px;padding:12px 0;border-top:1px solid var(--edge)}
.dsd .comparison .outdated-link {display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;border-top:1px solid var(--edge);margin-top:10px;padding-top:10px;overflow-wrap:anywhere;user-select:text}
.dsd .comparison .outdated-link button {align-self:center}
.dsd .comparison .match {overflow-wrap:anywhere}
.dsd .comparison .match>div,.dsd .comparison .match .line>div {min-width:0}
.dsd .comparison .match .line {flex-wrap:wrap}
.dsd .comparison .match input + div {flex:1}
.dsd .comparison .manual-match {display:grid;grid-template-columns:minmax(0,1fr);gap:5px}
.dsd .comparison .manual-match button {justify-self:start}
.dsd .comparison .link-list {padding-inline:4px;scroll-padding:5px}
.dsd .comparison .link-list :focus-visible {outline:2px solid var(--lav);outline-offset:1px}
.dsd .comparison .valid:empty {margin-top:-12px}
.dsd .comparison .link-tools input {flex:1 1 220px;min-width:0}
.dsd .comparison .link-list h3 {color:var(--lav);padding:10px 0}
.dsd .comparison .match input[type=checkbox] {flex:none}
.dsd .comparison .link-list {max-height:46vh}
.dsd .comparison button.accept {color:var(--good)}
.dsd .comparison .admin-message {max-height:190px;overflow:auto;overflow-wrap:anywhere;white-space:pre-wrap}
.dsd .comparison .admin-grid>div {min-width:0}
.dsd .comparison .admin-message,.dsd .comparison .match {user-select:text}
@container admin (max-width:500px) {
  .dsd .comparison .match {grid-template-columns:minmax(0,1fr);gap:4px}
}
</style>
