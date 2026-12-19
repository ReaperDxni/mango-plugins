<script setup lang="ts">
import { computed, nextTick } from 'vue'
import {
  ArrowRight, CalendarDays, ChartColumn, ChevronRight, CircleCheck, FileJson,
  FlaskConical, Gamepad2, Gavel, MessageCircle, RefreshCw, ShieldCheck, Ticket, TriangleAlert,
} from '@lucide/vue'
import { botModuleIds, type BotConfig, type BotModuleId } from '../engine/core/bot.ts'
import type { BotManagement } from './bot-management'
import type { Module } from './navigation'
import './bot-management.css'

const props = defineProps<{
  result?: BotManagement; original?: BotConfig; draft?: BotConfig; loading: boolean; validation?: string
}>()
const emit = defineEmits<{
  'update:draft': [config: BotConfig]; navigate: [destination: Module]; reload: []; cancel: []
}>()

const details = {
  welcome: { name: 'Welcome', icon: MessageCircle, destination: 'Onboarding',
    description: 'Greet new members with the welcome template.' },
  verification: { name: 'Verification', icon: ShieldCheck, destination: 'Onboarding',
    description: 'Grant a member role after accepting the rules.' },
  tickets: { name: 'Tickets', icon: Ticket, destination: 'Tickets',
    description: 'Open, assign and resolve support requests.' },
  moderation: { name: 'Moderation', icon: Gavel, destination: 'Moderation',
    description: 'Issue warnings and manage timeouts.' },
  events: { name: 'Events', icon: CalendarDays, destination: 'Events',
    description: 'Schedule events, sign up and join waitlists.' },
  polls: { name: 'Polls', icon: ChartColumn, destination: 'Polls',
    description: 'Create polls, vote and close voting.' },
  playtesting: { name: 'Playtesting', icon: Gamepad2, destination: 'Playtesting',
    description: 'Submit and review playtest applications.' },
} satisfies Record<BotModuleId, { name: string; icon: typeof Ticket; destination: Module; description: string }>

const saved = computed(() => props.original ?? (props.result?.state === 'ready' ? props.result.config : undefined))
const current = computed(() => props.draft ?? saved.value)
const changes = computed(() => botModuleIds.filter(id => saved.value?.modules[id] !== current.value?.modules[id]))
const enabled = computed(() => botModuleIds.filter(id => current.value?.modules[id]).length)
async function toggle(id: BotModuleId, event: Event) {
  const config = current.value
  if (!saved.value || !config) return
  const control = event.currentTarget
  emit('update:draft', { ...config, modules: { ...config.modules, [id]: !config.modules[id] } })
  // The pending changes panel can resize above the focused switch.
  await nextTick()
  if (control instanceof HTMLElement && control.matches(':focus'))
    control.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
</script>

<template>
  <div class="admin-view bot-management">
    <div class="scroll admin-body">
      <div class="admin-stack">
        <div class="line bot-heading">
          <div>
            <small class="line"><FlaskConical />Offline simulation</small>
            <h1>Bot Management</h1>
          </div>
          <button class="outline" :disabled="loading" @click="emit('reload')"><RefreshCw />Reload</button>
        </div>
        <p v-if="loading && !result" role="status">Reading bot settings from the linked project…</p>
        <div v-else-if="!result || result.state==='not-enabled'" class="admin-box">
          <h3>No bot configuration linked</h3>
          <p>Link a version 1 config/server.json and enable botManagement in discord-designer.json, then reload.</p>
        </div>
        <div v-else-if="result.state!=='ready'" class="admin-box" role="alert">
          <h3><TriangleAlert />Bot settings unavailable</h3>
          <p class="warn">{{ result.message }}</p>
          <p>Correct the linked project files and reload to try again.</p>
          <template v-if="draft">
            <p>Your pending changes are preserved. Delivery checks are unavailable.</p>
            <button class="outline" @click="emit('cancel')">Cancel changes</button>
          </template>
          <div v-if="result.state==='invalid-dependency'" class="line admin-actions">
            <button class="outline" @click="emit('navigate','Onboarding')">Onboarding <ArrowRight /></button>
            <button class="outline" @click="emit('navigate','Permissions')">Permissions <ArrowRight /></button>
          </div>
        </div>
        <div v-else-if="current" class="bot-grid">
          <section class="admin-box bot-status">
            <small class="line"><FileJson />config/bot.json</small>
            <h3 aria-live="polite">
              <template v-if="changes.length">{{ changes.length }} pending {{ changes.length===1 ? 'change' : 'changes' }}</template>
              <template v-else><CircleCheck />Saved settings</template>
            </h3>
            <template v-if="changes.length">
              <div v-for="id in changes" :key="id" class="line bot-change">
                <b>{{ details[id].name }}</b>
                <span><span class="sr-only">Original </span>{{ saved?.modules[id] ? 'Enabled' : 'Disabled' }}</span>
                <ArrowRight aria-hidden="true" />
                <span><span class="sr-only">Draft </span>{{ current.modules[id] ? 'Enabled' : 'Disabled' }}</span>
              </div>
              <p>This draft stays in this project view. Switching projects or closing the tab clears it. Simulations use the saved settings.</p>
            </template>
            <p v-else>These switches control offline actions. Existing records and permission checks stay available.</p>
            <p v-if="validation" class="warn" role="alert">{{ validation }}</p>
            <button v-if="changes.length" class="outline" @click="emit('cancel')">Cancel changes</button>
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
                  :aria-description="details[id].description" :checked="current.modules[id]"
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
