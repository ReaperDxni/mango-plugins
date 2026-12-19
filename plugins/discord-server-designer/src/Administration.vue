<script lang="ts">
import type { Community } from '../engine/community/index.ts'
export interface Draft { settings: Community; source?: string }
</script>
<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { ChevronRight, RefreshCw, FlaskConical, Clock3, CircleCheck, TriangleAlert, Users, Hash, Shield, ArrowRight } from '@lucide/vue'
import { botModuleIds, type BotConfig } from '../engine/core/bot.ts'
import { modules, type Module } from './navigation'
import Banner from './Banner.vue'
import { auditPermissions } from '../engine/core/permissions.ts'
import { inspectSecurity, securityReport } from '../engine/core/security.ts'
import { onboardingChannels, parseCommunity } from '../engine/community/index.ts'
import { defaults, demo, destination, problem, readAdministration, simulation, validateSettings, verificationProblem, type Samples } from './administration'
import type { Config } from './model'
import type { Workspace, Link } from './workspace'
import Onboarding from './Onboarding.vue'
import AccessReport from './AccessReport.vue'
import Practice from './Practice.vue'
import ProgressPanel from './ProgressPanel.vue'
import type { ProgressStore } from './projects'
import type { Session } from './administration'
import './admin.css'

const props = defineProps<{ botSamples?: Samples; switches?: BotConfig['modules']; blockedReason?: string; progressStore?: ProgressStore; page: Module; workspace?: Workspace; link?: Link; config: Config; identity: string; drafts: Map<string, Draft> }>()
const emit = defineEmits<{ refresh: []; dirty: [value: boolean]; 'update:page': [value: Module] }>()
const page = computed({ get: () => props.page, set: (name: Module) => emit('update:page',name) })
const prefix = destination(props.workspace, props.link)
const previous = props.drafts.get(props.identity)
const draft = ref<Draft>(previous ?? { settings: defaults(props.config) })
const baseline = computed(() => draft.value.source !== undefined ? parseCommunity(draft.value.source) : defaults(props.config))
const dirty = computed(() => {
  const { welcome, verification } = draft.value.settings
  return JSON.stringify([welcome, verification]) !== JSON.stringify([baseline.value.welcome, baseline.value.verification])
})
watch(dirty, value => emit('dirty', value), { immediate:true })
watch(draft, () => {
  if (dirty.value) props.drafts.set(props.identity, draft.value)
  else props.drafts.delete(props.identity)
}, { deep: true, flush: 'sync' })
const samples = shallowRef<Samples>()
const loading = ref(false)
const warning = ref('')
const actor = ref('')
const step = ref(10)
const revision = ref(0)
const reset = ref(0)
const generation = ref(0)
const rosterFailed = ref(false)
const confirmReload = ref(false)
const scroll = ref<HTMLElement>()
// A stable policy keeps existing exercise records readable when a switch changes.
const policy = {} as BotConfig['modules']
watch([() => props.switches, () => props.blockedReason], () => {
  for (const id of botModuleIds) policy[id] = !props.blockedReason && (props.switches?.[id] ?? true)
}, { immediate: true, flush: 'sync' })
const sessionState = computed(() => {
  reset.value
  try {
    if (rosterFailed.value) return { error: 'Fix the profile files and reload.' }
    const data = samples.value ?? demo(props.config)
    const { findings, newcomer } = inspectSecurity(props.config, data.fixture, data.threads)
    return { session: simulation(props.config, data, undefined, policy), findings: securityReport(findings), newcomer }
  } catch (e) {
    return { error: problem(e) }
  }
})
const restored = shallowRef<Session>()
const progressOpen = ref(false)
watch(sessionState, () => {
  restored.value = undefined
  progressOpen.value = false
}, { flush: 'sync' })
const session = computed(() => restored.value ?? sessionState.value.session)
// A file event can refresh Bot Management while this view stays mounted.
const stale = ref(false)
watch(() => props.botSamples, next => {
  if (!next) return
  const changed = JSON.stringify(next) !== JSON.stringify(samples.value)
  // Never silently discard an exercise when a profile or permission changes.
  stale.value = changed && !!session.value?.progress.count
  if (stale.value) progressOpen.value = false
  else if (changed) {
    rosterFailed.value = false
    samples.value = next
  }
})
function restore(next: Session) {
  progressOpen.value = false
  restored.value = next
  scroll.value?.scrollTo(0,0)
}
const report = computed(() => {
  revision.value
  const s = session.value
  return s && auditPermissions(props.config, s.current(), s.threads)
})
const profile = computed(() => session.value?.profiles.find(p => p.id === actor.value))
const muted = computed(() => {
  revision.value
  return session.value?.cases.muted(actor.value)
})
const verificationIssue = computed(() => {
  const id = draft.value.settings.verification?.roleId
  if (!id) return ''
  if (!session.value || (draft.value.source !== undefined && !samples.value))
    return 'Reload valid project permissions to verify the member role before saving.'
  if (!samples.value || !props.config.roles.some(role => role.id === id)) return ''
  return verificationProblem(props.config, samples.value, id)
})
const checks = computed(() => {
  const issues: string[] = []
  const settings = draft.value.settings
  try {
    validateSettings(props.config, settings)
    for (const id of onboardingChannels(settings)) {
      const channel = sessionState.value.newcomer?.channels.find(c => c.channelId === id)
      if (channel && (!channel.permissions.ViewChannel?.allowed || !channel.permissions.ReadMessageHistory?.allowed))
        issues.push('New members cannot read #' + channel.name + ' in this simulation.')
    }
  } catch (e) { issues.push(problem(e)) }
  const bot = report.value?.members.find(m => m.id === 'bot')
  const welcome = bot?.channels.find(c => c.channelId === settings.welcome.channelId)
  if (welcome && !welcome.permissions.SendMessages?.allowed)
    issues.push('The bot cannot post in #' + welcome.name + ' in this simulation.')
  if (verificationIssue.value) issues.push(verificationIssue.value)
  return issues
})
watch(session, s => {
  generation.value++
  if (!restored.value) actor.value = s?.profiles[0]?.id ?? ''
  revision.value++
}, { immediate: true })
watch([page, confirmReload], () => { scroll.value?.scrollTo(0, 0) })
const staff = computed(() => session.value?.profiles.find(p => p.staff && !session.value?.cases.muted(p.id)))
const hint = computed(() => {
  if (props.blockedReason || botModuleIds.some(id => page.value.toLowerCase() === id && props.switches?.[id] === false)) return ''
  if (!profile.value || profile.value.staff && !muted.value) return ''
  switch (page.value) {
    case 'Events': return 'To schedule events, switch to a staff profile.'
    case 'Polls': return 'To create polls, switch to a staff profile.'
    case 'Moderation': return 'Only staff can issue warnings or timeouts.'
    case 'Tickets': return 'Open a request here, then switch to staff to answer it.'
    case 'Playtesting': return 'Switch to staff to review applications.'
    default: return ''
  }
})
async function load(discard = false) {
  confirmReload.value = false
  if (discard) emit('refresh')
  if (discard) draft.value = { settings: defaults(props.config) }
  if (prefix === undefined || !props.workspace) { reset.value++; return }
  const atStart = props.botSamples
  stale.value = false
  loading.value = true
  warning.value = ''
  samples.value = undefined
  rosterFailed.value = false
  try {
    const { community, samples: roster } = await readAdministration(props.workspace, prefix)
    if (community.status === 'fulfilled') {
      if (!previous || discard) draft.value = { source: community.value.text, settings: community.value.value }
      else if (draft.value.source !== community.value.text) warning.value = 'Community file changed. Export your draft before reloading.'
    } else warning.value = 'Community file unavailable. ' + problem(community.reason)
    if (props.botSamples && atStart !== props.botSamples) samples.value = props.botSamples
    else if (roster.status === 'fulfilled') samples.value = roster.value
    else {
      rosterFailed.value = true
      warning.value += ' Check config/permissions.json and config/threads.json. ' + problem(roster.reason)
    }
  } catch (e) {
    warning.value = problem(e)
  } finally { loading.value = false }
}
onMounted(() => load())
function advance() {
  if (!session.value || !Number.isInteger(step.value) || step.value < 1 || step.value > 1440) return
  try {
    session.value.cases.advance(actor.value, step.value)
    revision.value++
  } catch (e) { warning.value = problem(e) }
}
</script>

<template>
  <div class="admin">
    <div class="admin-view">
      <div class="admin-tools line">
        <small class="line"><FlaskConical />{{ stale || sessionState.error ? 'Simulation paused' : samples ? 'Offline simulation' : 'Demo profiles' }}</small>
        <label v-if="profile && !stale" class="line">Act as
          <select v-model="actor" aria-label="Act as">
            <option v-for="p in session?.profiles" :key="p.id" :value="p.id">{{ p.id }}{{ p.staff ? ' · Staff' : '' }}</option>
          </select>
        </label>
        <small v-if="muted" class="warn">Timed out</small>
        <span class="space" />
        <small v-if="session" class="line"><Clock3 />{{ session.cases.minute }} min</small>
        <template v-if="profile?.staff && !muted && !stale">
          <button :disabled="loading" @click="progressOpen=true">Progress</button>
          <input v-model.number="step" type="number" min="1" max="1440" aria-label="Minutes to advance">
          <button :disabled="!Number.isInteger(step) || step<1 || step>1440" @click="advance">Advance</button>
        </template>
        <button title="Reload settings and reset simulation" :disabled="loading" @click="confirmReload=!confirmReload"><RefreshCw />Reload</button>
      </div>
      <ProgressPanel :policy="policy" :key="JSON.stringify([switches,blockedReason])" v-if="progressOpen && session && profile?.staff && !muted" :session="session" :identity="identity"
        :store="progressStore" :config="config" :samples="samples" @restore="restore" @close="progressOpen=false"/>
      <div ref="scroll" class="scroll admin-body">
        <div class="admin-stack">
          <div v-if="confirmReload" class="admin-box">
            <b>Discard community edits and reset this simulation?</b>
            <div class="line"><button class="outline" @click="confirmReload=false">Cancel</button>
              <button class="primary" @click="load(true)">Discard and reload</button></div>
          </div>
          <p v-if="loading">Reading project settings…</p>
          <p v-else-if="stale" role="alert" class="warn">
            Project permissions changed. Simulation paused to preserve your exercise. Reload to reset it and use the new permissions.
          </p>
          <template v-else>
            <p v-if="warning" class="warn" role="alert">{{ warning }}</p>
            <p v-if="sessionState.error" role="alert" class="warn">Simulation unavailable. {{ sessionState.error }}</p>
            <template v-if="page==='Administration'">
              <div class="admin-intro">
                <Banner/>
                <small>{{ samples ? 'SERVER OVERVIEW' : 'LOCAL PREVIEW' }}</small>
                <h1>{{ config.server.name }}</h1>
                <div class="line">
                  <span><Hash />{{ config.categories.flatMap(c=>c.channels).length }} channels</span>
                  <span><Shield />{{ config.roles.length }} roles</span>
                  <span><Users />{{ session?.profiles.length ?? 0 }} profiles</span>
                </div>
              </div>
              <p v-if="blockedReason" role="alert" class="warn">{{ blockedReason }}</p>
              <h3>Server setup</h3>
              <div class="admin-grid setup-grid">
                <button class="admin-tile" @click="page='Onboarding'">
                  <i><TriangleAlert v-if="checks.length"/><CircleCheck v-else/></i>
                  <div><b>{{ dirty ? 'Continue editing onboarding' : 'Welcome & verification' }}</b>
                    <p>{{ checks[0] ?? (report ? 'All onboarding checks passed.' : 'Access checks unavailable.') }}</p>
                    <small v-if="checks.length>1">{{ checks.length - 1 }} more to review</small>
                  </div><ChevronRight/>
                </button>
                <button class="admin-tile" @click="page='Permissions'">
                  <i><Shield/></i>
                  <div><b>Check member access</b><p>Compare profiles and review permissions.</p>
                    <small v-if="sessionState.findings?.findings.length">{{ sessionState.findings.findings.length }} access {{ sessionState.findings.findings.length===1 ? 'finding' : 'findings' }}</small>
                  </div><ChevronRight/>
                </button>
              </div>
              <h3>Try a simulation</h3>
              <div class="exercise-list">
                <button v-for="item in modules.slice(3)" :key="item.name" class="admin-tile" @click="page=item.name">
                  <i><component :is="item.icon"/></i><div><b>{{ item.name }}</b><p>{{ item.description }}</p></div><ChevronRight />
                </button>
              </div>
              <p v-if="prefix===undefined">Link a bot project’s config/server.json to load project settings. Local previews can export community.json.</p>
            </template>
            <template v-else>
              <h1>{{ page }}</h1>
              <div v-if="hint" class="line staff-help">
                <p>{{ hint }}</p>
                <button v-if="staff" class="outline" @click="actor=staff.id">Act as {{ staff.id }}<ArrowRight/></button>
                <small v-else>No active staff profile available.</small>
              </div>
              <Onboarding :modules="switches" :blocked-reason="blockedReason" v-if="page==='Onboarding'" :settings="draft.settings" :source="draft.source" :dirty="dirty" :samples="samples" :verification-issue="verificationIssue"
                :workspace="workspace" :link="link" :config="config" :checks="checks" :actor="actor"
                :roles="report?.members.find(m=>m.id===actor)?.roleIds ?? []" @saved="draft.source=$event; emit('refresh')" />
              <AccessReport v-else-if="page==='Permissions' && session && report" :report="report" :actor="actor"
                :config="config" :session="session" :findings="sessionState.findings!.findings" />
              <Practice :modules="switches" :blocked-reason="blockedReason" v-else-if="session && profile && page!=='Permissions'" :key="actor + ':' + generation" :session="session"
                :actor="actor" :staff="profile.staff" :muted="!!muted" :page="page" :revision="revision"
                :config="config" @changed="revision++"/>
              <p v-else>Check the sample members in config/permissions.json and reload.</p>
            </template>
          </template>
        </div>
      </div>
      <footer class="line">Offline only
        <button v-if="dirty && page!=='Onboarding'" @click="page='Onboarding'">Unsaved onboarding draft <ArrowRight/></button>
        <span v-else>{{ dirty ? 'Community edits unsaved' : 'Save via Progress as staff before leaving or editing the layout.' }}</span>
      </footer>
    </div>
  </div>
</template>
