<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch, watchPostEffect } from 'vue'
import {
  ArrowRight, CalendarDays, ChartColumn, ChevronRight, CircleCheck, FileJson,
  FileCheck, FlaskConical, Gamepad2, Gavel, MessageCircle, RefreshCw, Save, ShieldCheck, Ticket, TriangleAlert,
} from '@lucide/vue'
import { botModuleIds, type BotConfig, type BotModuleId } from '../engine/core/bot.ts'
import { useBotReview } from './useBotManagement'
import type { BotManagement } from './bot-management'
import type { Module } from './navigation'
import './bot-management.css'

const props = defineProps<{
  result?: BotManagement; original?: BotConfig; draft?: BotConfig; loading: boolean; validation?: string
  saving?: boolean; saveError?: string; saveStatus?: string
}>()
const emit = defineEmits<{
  'update:draft': [config: BotConfig]; navigate: [destination: Module]; reload: []; cancel: []; save: []
}>()

const { reviewed, review, confirm } = useBotReview(props)
const heading = ref<HTMLElement>()
async function showReview() {
  review()
  await nextTick()
  heading.value?.focus()
  heading.value?.scrollIntoView({ block: 'nearest' })
}

const statusHeading = ref<HTMLElement>()
const panel = ref<HTMLElement>()
const focusRequested = shallowRef<HTMLElement | 'status'>()
watch(() => props.loading, loading => {
  // Capture before the render disables switches and removes any reviewed proposal.
  const active = document.activeElement
  if (loading && !focusRequested.value && active instanceof HTMLElement && panel.value?.contains(active))
    focusRequested.value = active
})
watchPostEffect(() => {
  const target = focusRequested.value
  if (!target || props.saving || props.loading) return
  focusRequested.value = undefined
  if (document.activeElement !== document.body) return
  if (target !== 'status' && target.isConnected && !target.matches(':disabled')) target.focus()
  else statusHeading.value?.focus()
})
function save() {
  if (!confirm()) return
  focusRequested.value = 'status'
  emit('save')
}
function reload() {
  focusRequested.value = 'status'
  emit('reload')
}
function cancel() {
  focusRequested.value = 'status'
  emit('cancel')
}

const details = {
  welcome: { name: 'Welcome', icon: MessageCircle, destination: 'Onboarding',
    description: 'Greet new members with the welcome template.',
    action: 'welcome messages for new members' },
  verification: { name: 'Verification', icon: ShieldCheck, destination: 'Onboarding',
    description: 'Grant a member role after accepting the rules.',
    action: 'role assignments after rule acceptance' },
  tickets: { name: 'Tickets', icon: Ticket, destination: 'Tickets',
    description: 'Open, assign and resolve support requests.',
    action: 'new tickets, assignments, replies and status changes' },
  moderation: { name: 'Moderation', icon: Gavel, destination: 'Moderation',
    description: 'Issue warnings and manage timeouts.',
    action: 'warnings, timeouts and revocations' },
  events: { name: 'Events', icon: CalendarDays, destination: 'Events',
    description: 'Schedule events, sign up and join waitlists.',
    action: 'event scheduling, cancellations and registration changes' },
  polls: { name: 'Polls', icon: ChartColumn, destination: 'Polls',
    description: 'Create polls, vote and close voting.',
    action: 'new polls, votes and early closure' },
  playtesting: { name: 'Playtesting', icon: Gamepad2, destination: 'Playtesting',
    description: 'Submit and review playtest applications.',
    action: 'applications, withdrawals and staff decisions' },
} satisfies Record<BotModuleId, { name: string; icon: typeof Ticket; destination: Module; description: string; action: string }>

const saved = computed(() => props.original ?? (props.result?.state === 'ready' ? props.result.config : undefined))
const current = computed(() => props.draft ?? saved.value)
const changes = computed(() => botModuleIds.filter(id => saved.value?.modules[id] !== current.value?.modules[id]))
const enabled = computed(() => botModuleIds.filter(id => current.value?.modules[id]).length)
async function toggle(id: BotModuleId, event: Event) {
  const config = current.value
  const control = event.currentTarget
  if (!(control instanceof HTMLInputElement)) return
  if (!props.saving && !props.loading && saved.value && config)
    emit('update:draft', { ...config, modules: { ...config.modules, [id]: !config.modules[id] } })
  await nextTick()
  // Native activation flips checked even when ending a conflict leaves Vue's bound value unchanged.
  if (current.value) control.checked = current.value.modules[id]
  // The pending changes panel can resize above the focused switch.
  if (control.matches(':focus'))
    control.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
</script>

<template>
  <div ref="panel" class="admin-view bot-management">
    <div class="scroll admin-body">
      <div class="admin-stack">
        <div class="line bot-heading">
          <div>
            <small class="line"><FlaskConical />Offline simulation</small>
            <h1>Bot Management</h1>
            <p v-if="loading && result && !saving" role="status">Checking permissions and modules…</p>
          </div>
          <button class="outline" :disabled="loading || saving" @click="reload"><RefreshCw />Reload</button>
        </div>
        <p v-if="loading && !result" role="status">Reading bot settings from the linked project…</p>
        <div v-else-if="!result || result.state==='not-enabled'" class="admin-box">
          <h3>No bot configuration linked</h3>
          <p>Link a version 1 config/server.json and enable botManagement in discord-designer.json, then reload.</p>
        </div>
        <div v-else-if="result.state!=='ready'" :class="{ 'bot-grid': draft }">
          <section class="admin-box" role="alert">
            <h3 ref="statusHeading" tabindex="-1"><TriangleAlert />Bot settings unavailable</h3>
            <p class="warn">{{ result.message }}</p>
            <p v-if="saveError && saveError!==result.message">{{ saveError }}</p>
            <p>Correct the linked project files and choose <b>Reload</b> to check again.</p>
            <div v-if="result.state==='invalid-dependency'" class="line admin-actions">
              <button class="outline" @click="emit('navigate','Onboarding')">Onboarding <ArrowRight /></button>
              <button class="outline" @click="emit('navigate','Permissions')">Permissions <ArrowRight /></button>
            </div>
          </section>
          <section v-if="draft" class="admin-box bot-status">
            <h3><FileJson />Draft preserved</h3>
            <div v-for="id in changes" :key="id" class="line bot-change">
              <b>{{ details[id].name }}</b>
              <span><span class="sr-only">Draft </span>{{ draft.modules[id] ? 'Enabled' : 'Disabled' }}</span>
            </div>
            <p>Review your changes again after recovery. Switching projects or closing the tab clears this draft.</p>
            <button class="outline" :disabled="saving || loading" @click="cancel">Cancel changes</button>
          </section>
        </div>
        <div v-else-if="current" class="bot-grid">
          <section class="admin-box bot-status" :class="{ reviewing: reviewed }">
            <small class="line"><FileJson />{{ result.path }}</small>
            <h2 v-if="reviewed" ref="heading" tabindex="-1">Review changes</h2>
            <h3 ref="statusHeading" tabindex="-1" aria-live="polite">
              <template v-if="changes.length">{{ changes.length }} pending {{ changes.length===1 ? 'change' : 'changes' }}</template>
              <template v-else><CircleCheck />Saved settings</template>
            </h3>
            <template v-if="changes.length">
              <div v-for="id in changes" :key="id" class="bot-impact">
                <div class="line bot-change">
                  <b>{{ details[id].name }}</b>
                  <span><span class="sr-only">Original </span>{{ saved?.modules[id] ? 'Enabled' : 'Disabled' }}</span>
                  <ArrowRight aria-hidden="true" />
                  <span><span class="sr-only">Draft </span>{{ current.modules[id] ? 'Enabled' : 'Disabled' }}</span>
                </div>
                <p v-if="reviewed">Offline simulations will {{ current.modules[id] ? 'allow' : 'block' }} {{ details[id].action }}.</p>
              </div>
              <template v-if="reviewed">
                <p>Saving replaces only the module file shown above. Existing records and permissions stay unchanged.</p>
                <details>
                  <summary>Compare JSON</summary>
                  <p>Current file</p>
                  <pre>{{ reviewed.expected }}</pre>
                  <p>Reviewed changes</p>
                  <pre>{{ reviewed.value }}</pre>
                </details>
              </template>
              <p v-else-if="!saving">Simulations use the saved settings. Switching projects or closing the tab clears this draft.</p>
            </template>
            <p v-else>These switches control offline actions. Existing records and permission checks stay available.</p>
            <p v-if="validation || saveError" class="warn" role="alert">{{ saveError || validation }}</p>
            <details v-if="draft && original && validation && result.state==='ready'">
              <summary>Compare with saved settings</summary>
              <div v-for="id in botModuleIds" :key="id" class="line bot-change">
                <b>{{ details[id].name }}</b>
                <span>Saved {{ result.config.modules[id] ? 'on' : 'off' }}</span>
                <span>Draft {{ draft.modules[id] ? 'on' : 'off' }}</span>
              </div>
            </details>
            <p v-if="saving" role="status">Saving and verifying settings…</p>
            <p v-else-if="saveStatus" class="valid" role="status">{{ saveStatus }}</p>
            <div v-if="changes.length" class="line admin-actions">
              <button v-if="reviewed" class="primary" :disabled="saving || loading || !!validation" @click="save">
                <Save />Save reviewed changes
              </button>
              <button v-else class="primary" :disabled="saving || loading || !!validation" @click="showReview">
                <FileCheck />Review changes
              </button>
              <button class="outline" :disabled="saving || loading" @click="cancel">Cancel changes</button>
            </div>
          </section>
          <section class="bot-list">
            <div class="line bot-total">
              <h2>Modules</h2>
              <span class="space"/>
              <small role="status">{{ enabled }} of {{ botModuleIds.length }} enabled{{ changes.length ? ' in draft' : '' }}</small>
            </div>
            <div v-for="id in botModuleIds" :key="id" class="bot-row" :class="{ pending: changes.includes(id) }">
              <i aria-hidden="true"><component :is="details[id].icon" /></i>
              <h3>{{ details[id].name }}<small v-if="changes.includes(id)">Pending</small></h3>
              <p>{{ details[id].description }}</p>
              <button :aria-label="details[id].destination==='Onboarding' ? 'Open Onboarding for ' + details[id].name : 'Open ' + details[id].name + ' exercise'"
                @click="emit('navigate',details[id].destination)">
                {{ details[id].destination==='Onboarding' ? 'Onboarding' : 'Exercise' }}<ChevronRight />
              </button>
              <label class="line">
                {{ current.modules[id] ? 'Enabled' : 'Disabled' }}
                <input type="checkbox" class="switch" role="switch" :aria-label="details[id].name"
                  :aria-description="details[id].description" :disabled="saving || loading" :checked="current.modules[id]"
                  @change="toggle(id, $event)" @keydown.enter.prevent="toggle(id, $event)">
              </label>
            </div>
          </section>
          <section class="admin-box bot-delivery">
            <h3><TriangleAlert v-if="result.warnings.length" /><CircleCheck v-else />Simulated delivery</h3>
            <p v-if="!result.warnings.length">No delivery warnings in the saved project.</p>
            <template v-else>
              <small>{{ result.warnings.length }} {{ result.warnings.length===1 ? 'warning' : 'warnings' }} in the saved project</small>
              <details v-for="(warning,index) in result.warnings" :key="warning.code + '/' + warning.target" :open="index===0">
                <summary>Target <b>{{ warning.target }}</b></summary>
                <p>{{ warning.message }}</p>
                <p>{{ warning.recommendation }}</p>
              </details>
            </template>
            <button class="outline" @click="emit('navigate','Permissions')"><ShieldCheck />Check permissions</button>
          </section>
        </div>
      </div>
    </div>
  </div>
</template>
