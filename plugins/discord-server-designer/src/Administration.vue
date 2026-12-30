<script lang="ts">
import type { Community } from '../engine/community/index.ts'
export interface Draft { settings: Community; source?: string }
</script>
<script setup lang="ts">
import { useLocale } from './locale'
import { computed, nextTick, onMounted, ref, shallowRef, watch } from 'vue'
import { PauseCircle, ChevronRight, RefreshCw, FlaskConical, Clock3, CircleCheck, TriangleAlert, Users, Hash, Shield, ArrowRight } from '@lucide/vue'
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

const tr = useLocale()
const props = defineProps<{ checking?: boolean; botSamples?: Samples; switches?: BotConfig['modules']; blockedReason?: string; progressStore?: ProgressStore; page: Module; workspace?: Workspace; link?: Link; config: Config; identity: string; drafts: Map<string, Draft> }>()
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
const rosterWarning = ref('')
// The audit and onboarding always use the latest samples. Only the recorded
// exercise stays on its original roster until reset or recovery.
const paused = shallowRef<{ exercise: Session; samples: Samples }>()
const confirmReload = ref(false)
const scroll = ref<HTMLElement>()
// A stable policy keeps existing exercise records readable when a switch changes.
const policy = {} as BotConfig['modules']
watch([() => props.switches, () => props.blockedReason, () => props.checking, paused], () => {
  for (const id of botModuleIds) policy[id] = !props.checking && !paused.value && !props.blockedReason && (props.switches?.[id] ?? true)
}, { immediate: true, flush: 'sync' })
const sessionState = computed(() => {
  reset.value
  try {
    if (rosterWarning.value) return { error: 'Fix the profile files and reload.' }
    const data = samples.value ?? demo(props.config)
    const { findings, newcomer } = inspectSecurity(props.config, data.fixture, data.threads)
    return { session: simulation(props.config, data, undefined, policy), findings: securityReport(findings), newcomer }
  } catch (e) {
    return { error: problem(e) }
  }
})
const restored = shallowRef<Session>()
const progressOpen = ref(false)
const importing = ref(false)
const importInterrupted = ref(false)
function expireProgress() {
  if (importing.value) importInterrupted.value = true
  progressOpen.value = false
}
// Keep the permission view only for the lifetime of the underlying roster.
const auditVersion = ref(0)
watch(sessionState, () => {
  auditVersion.value++
  restored.value = undefined
  expireProgress()
}, { flush: 'sync' })
const session = computed(() => restored.value ?? sessionState.value.session)
const exercise = computed(() => paused.value?.exercise ?? session.value)
// Keep the session intact for recovery, but never expose an unverified staff profile.
const unverified = computed(() => loading.value || props.checking || (!!props.blockedReason && !props.botSamples))
const view = ref<HTMLElement>()
const checkingStatus = ref<HTMLElement>()
// Chromium may still report a just-disabled button as focused until the next
// frame. Move to the status before that blur and respect subsequent navigation.
let returnFocus: HTMLElement | undefined
watch(() => props.checking, async checking => {
  const focused = document.activeElement
  const previous = returnFocus
  returnFocus = undefined
  if (!(focused instanceof HTMLElement) || !view.value?.contains(focused)) return
  const onStatus = focused === checkingStatus.value
  await nextTick()
  if (checking !== props.checking || !view.value?.getClientRects().length) return
  if (document.activeElement !== document.body &&
      !(document.activeElement === focused && focused.matches(':disabled'))) return
  if (checking) {
    returnFocus = focused
    checkingStatus.value?.focus()
  } else if (onStatus && previous && view.value.contains(previous) &&
             previous.getClientRects().length && !previous.matches(':disabled')) {
    previous.focus()
  } else view.value.querySelector('h1')?.focus()
})
watch(() => props.botSamples, next => {
  if (!next) return
  rosterWarning.value = ''
  const incoming = JSON.stringify(next)
  if (incoming === JSON.stringify(samples.value)) return
  confirmReload.value = false
  const frozen = paused.value
  if (!frozen && samples.value && session.value?.progress.count)
    paused.value = { exercise: session.value, samples: samples.value }
  samples.value = next
  if (frozen && incoming === JSON.stringify(frozen.samples)) {
    restored.value = frozen.exercise
    paused.value = undefined
  }
})
function restart() {
  if (!confirmReload.value || !paused.value || unverified.value) return
  // A fresh session for the latest samples is already serving the read-only audit.
  confirmReload.value = false
  progressOpen.value = false
  paused.value = undefined
  generation.value++
}
function restore(next: Session) {
  if (!progressOpen.value || !canBackUp.value || paused.value || unverified.value) return
  generation.value++
  progressOpen.value = false
  restored.value = next
  scroll.value?.scrollTo(0,0)
}
const report = computed(() => {
  revision.value
  if (unverified.value) return
  const s = session.value
  return s && auditPermissions(props.config, s.current(), s.threads)
})
const profile = computed(() => unverified.value ? undefined : session.value?.profiles.find(p => p.id === actor.value))
const muted = computed(() => {
  revision.value
  return session.value?.cases.muted(actor.value)
})
const backupProfiles = computed(() => {
  revision.value
  const current = session.value
  if (unverified.value || !current || (paused.value && (!props.botSamples || props.blockedReason))) return []
  const prior = paused.value?.exercise
  return current.profiles.filter(p => p.staff && !current.cases.muted(p.id) &&
    (!prior || (prior.profiles.some(old => old.id === p.id && old.staff) && !prior.cases.muted(p.id))))
})
const canBackUp = computed(() => backupProfiles.value.some(p => p.id === actor.value))
// Only a file chooser may outlive the modal. Session changes and project
// switches discard it. The panel replays the file under the verified policy.
const keepProgress = computed(() => canBackUp.value ||
  (props.checking && importing.value && props.workspace?.active !== false))
watch(keepProgress, allowed => { if (!allowed) expireProgress() })
// A policy replacement without a visible suspension must invalidate old reviews too.
watch([() => props.switches, () => props.blockedReason, () => props.checking], ([,,checking], [,,wasChecking]) => {
  if (!checking && !wasChecking) expireProgress()
})
watch(progressOpen, open => { if (!open) importing.value = false }, { flush:'sync' })
watch(page, () => { progressOpen.value = importInterrupted.value = false })
const verificationIssue = computed(() => {
  const id = draft.value.settings.verification?.roleId
  if (props.checking) return ''
  if (unverified.value) return 'Reload valid project permissions before saving.'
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
      if (!unverified.value && channel && (!channel.permissions.ViewChannel?.allowed || !channel.permissions.ReadMessageHistory?.allowed))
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
  if (!s?.profiles.some(p => p.id === actor.value)) actor.value = s?.profiles[0]?.id ?? ''
  revision.value++
}, { immediate: true })
watch(() => props.config, () => { generation.value++ })
watch([page, confirmReload, paused], () => { scroll.value?.scrollTo(0, 0) })
const staff = computed(() => session.value?.profiles.find(p => p.staff && !session.value?.cases.muted(p.id)))
const hint = computed(() => {
  if (unverified.value || paused.value || props.blockedReason || botModuleIds.some(id => page.value.toLowerCase() === id && props.switches?.[id] === false)) return ''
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
  if (discard && (!confirmReload.value || unverified.value || loading.value || paused.value)) return
  confirmReload.value = false
  if (discard) {
    generation.value++
    emit('refresh')
    draft.value = { settings: defaults(props.config) }
  }
  if (prefix === undefined || !props.workspace) { reset.value++; return }
  const atStart = props.botSamples
  loading.value = true
  warning.value = ''
  samples.value = undefined
  rosterWarning.value = ''
  try {
    const { community, samples: roster } = await readAdministration(props.workspace, prefix)
    if (community.status === 'fulfilled') {
      if (!previous || discard) draft.value = { source: community.value.text, settings: community.value.value }
      else if (draft.value.source !== community.value.text) warning.value = 'Community file changed. Export your draft before reloading.'
    } else warning.value = 'Community file unavailable. ' + problem(community.reason)
    if (props.botSamples && (props.botSamples.cc || atStart !== props.botSamples)) samples.value = props.botSamples
    else if (roster.status === 'fulfilled') samples.value = roster.value
    else {
      rosterWarning.value = 'Check config/permissions.json and config/threads.json. ' + problem(roster.reason)
    }
  } catch (e) {
    warning.value = problem(e)
    // A linked exercise must never switch to demo staff when its marker read fails.
    if (atStart || props.botSamples || props.checking || props.blockedReason)
      rosterWarning.value = 'Cannot load project profiles. Check discord-designer.json and reload.'
  } finally { loading.value = false }
}
onMounted(() => load())
function actAs(id: string) {
  if (!unverified.value && session.value?.profiles.some(p => p.id === id)) actor.value = id
}
function showProgress() {
  if (!canBackUp.value || loading.value) return
  importInterrupted.value = false
  progressOpen.value = true
}
function advance() {
  if (!profile.value?.staff || muted.value || paused.value || !session.value || !Number.isInteger(step.value) || step.value < 1 || step.value > 1440) return
  try {
    session.value.cases.advance(actor.value, step.value)
    revision.value++
  } catch (e) { warning.value = problem(e) }
}
</script>

<template>
  <div class="admin">
    <div ref="view" class="admin-view">
      <div class="admin-tools line">
        <small class="line"><FlaskConical />{{ unverified || paused || sessionState.error ? 'Simulation paused' : samples ? 'Offline simulation' : 'Demo profiles' }}</small>
        <label v-if="profile" class="line">{{ tr('Act as') }}
          <select :value="actor" :aria-label="tr('Act as')" @change="actAs(($event.target as HTMLSelectElement).value)">
            <option v-for="p in session?.profiles" :key="p.id" :value="p.id">{{ p.id }}{{ p.staff ? ' · Staff' : '' }}</option>
          </select>
        </label>
        <small v-if="profile && muted" class="warn">{{ tr('Timed out') }}</small>
        <span class="space" />
        <small v-if="exercise" class="line"><Clock3 />{{ exercise.cases.minute }} {{ tr('min') }}</small>
        <button v-if="canBackUp" :disabled="loading" @click="showProgress">{{ tr('Progress') }}</button>
        <template v-if="profile?.staff && !muted && !paused">
          <input v-model.number="step" type="number" min="1" max="1440" :aria-label="tr('Minutes to advance')">
          <button :disabled="!Number.isInteger(step) || step<1 || step>1440" @click="advance">{{ tr('Advance') }}</button>
        </template>
        <button v-if="unverified" :disabled="loading || checking" @click="!checking && emit('refresh')"><RefreshCw />{{ tr('Reload') }}</button>
        <button v-else-if="paused" @click="confirmReload=!confirmReload"><RefreshCw />{{ tr('Restart exercise') }}</button>
        <button v-else :title="tr('Reload settings and reset simulation')" :disabled="loading" @click="confirmReload=!confirmReload"><RefreshCw />{{ tr('Reload') }}</button>
      </div>
      <div v-if="checking" ref="checkingStatus" class="line admin-checking" role="status" tabindex="-1">
        <RefreshCw aria-hidden="true"/>{{ blockedReason || 'Checking permissions and modules…' }}
      </div>
      <p v-if="importInterrupted && !checking" role="status" class="admin-box">
        {{ tr('Import cancelled because access changed. When an active staff profile can restore progress, choose Import simulation again.') }}
      </p>
      <ProgressPanel :policy="policy" :backup-only="!!paused" :checking="checking" @importing="importing=$event"
        v-if="progressOpen && exercise && keepProgress" :session="exercise" :identity="identity"
        :store="progressStore" :config="config" :samples="samples" @restore="restore" @close="progressOpen=false"/>
      <div ref="scroll" class="scroll admin-body">
        <div class="admin-stack">
          <h1 v-if="page!=='Administration'" tabindex="-1">{{ tr(page) }}</h1>
          <div v-if="paused && confirmReload && !unverified" class="admin-box">
            <b>{{ tr('Restart with the current permissions?') }}</b>
            <p>{{ tr('This clears the paused exercise and unfinished practice forms. Your onboarding draft and saved backups stay intact.') }}</p>
            <div class="line"><button class="outline" @click="confirmReload=false">{{ tr('Cancel') }}</button>
              <button class="primary" @click="restart">{{ tr('Confirm restart') }}</button></div>
          </div>
          <div v-else-if="confirmReload && !unverified" class="admin-box">
            <b>{{ tr('Discard community edits and reset this simulation?') }}</b>
            <div class="line"><button class="outline" @click="confirmReload=false">{{ tr('Cancel') }}</button>
              <button class="primary" @click="load(true)">{{ tr('Discard and reload') }}</button></div>
          </div>
          <p v-if="loading" role="status">{{ tr('Reading project settings…') }}</p>
          <template v-else>
            <div v-if="paused && !unverified" role="alert" class="admin-box exercise-paused">
              <PauseCircle />
              <div>
                <b>{{ tr('Project permissions changed. Exercise paused.') }}</b>
                <p>{{ tr('Onboarding and Permissions use the latest settings. Restart the exercise to continue.') }}</p>
                <p v-if="canBackUp">{{ tr('Use Progress to back up the paused exercise first.') }}</p>
                <p v-else-if="backupProfiles.length">{{ tr('Choose a staff profile active in both versions to back up progress.') }}</p>
                <p v-else>{{ tr('No staff profile is eligible to back up this exercise with the current permissions.') }}</p>
              </div>
            </div>
            <p v-if="rosterWarning" class="warn" role="alert">{{ rosterWarning }}</p>
            <p v-if="warning" class="warn" role="alert">{{ warning }}</p>
            <p v-if="sessionState.error" role="alert" class="warn">{{ tr('Simulation unavailable.') }} {{ sessionState.error }}</p>
            <template v-if="page==='Administration'">
              <div class="admin-intro">
                <Banner/>
                <small>{{ samples ? 'SERVER OVERVIEW' : 'LOCAL PREVIEW' }}</small>
                <h1 tabindex="-1">{{ config.server.name }}</h1>
                <div class="line">
                  <span><Hash />{{ config.categories.flatMap(c=>c.channels).length }} {{ tr('channels') }}</span>
                  <span><Shield />{{ config.roles.length }} {{ tr('roles') }}</span>
                  <span><Users />{{ session?.profiles.length ?? 0 }} {{ tr('profiles') }}</span>
                </div>
              </div>
              <p v-if="blockedReason && !checking" role="alert" class="warn">{{ blockedReason }}</p>
              <h3>{{ tr('Server setup') }}</h3>
              <div class="admin-grid setup-grid">
                <button class="admin-tile" @click="page='Onboarding'">
                  <i><RefreshCw v-if="checking"/><TriangleAlert v-else-if="checks.length"/><CircleCheck v-else/></i>
                  <div><b>{{ dirty ? 'Continue editing onboarding' : 'Welcome & verification' }}</b>
                    <p>{{ checking ? 'Review the welcome message and verification rule.' : checks[0] ?? (report ? 'All onboarding checks passed.' : 'Access checks unavailable.') }}</p>
                    <small v-if="checks.length>1">{{ checks.length - 1 }} {{ tr('more to review') }}</small>
                  </div><ChevronRight/>
                </button>
                <button class="admin-tile" @click="page='Permissions'">
                  <i><Shield/></i>
                  <div><b>{{ tr('Check member access') }}</b><p>{{ tr('Compare profiles and review permissions.') }}</p>
                    <small v-if="!unverified && sessionState.findings?.findings.length">{{ sessionState.findings.findings.length }} {{ tr('access') }} {{ sessionState.findings.findings.length===1 ? 'finding' : 'findings' }}</small>
                  </div><ChevronRight/>
                </button>
              </div>
              <h3>{{ tr('Try a simulation') }}</h3>
              <div class="exercise-list">
                <button v-for="item in modules.slice(3)" :key="item.name" class="admin-tile" @click="page=item.name">
                  <i><component :is="item.icon"/></i><div><b>{{ tr(item.name) }}</b><p>{{ tr(item.description) }}</p></div><ChevronRight />
                </button>
              </div>
              <p v-if="prefix===undefined">{{ tr('Link a bot project’s config/server.json to load project settings. Local previews can export community.json.') }}</p>
            </template>
            <template v-else>
              <div v-if="hint" class="line staff-help">
                <p>{{ hint }}</p>
                <button v-if="staff" class="outline" @click="actAs(staff.id)">{{ tr('Act as') }} {{ staff.id }}<ArrowRight/></button>
                <small v-else>{{ tr('No active staff profile available.') }}</small>
              </div>
              <Onboarding :checking="checking" :modules="switches" :paused="!!paused" :blocked-reason="blockedReason" v-if="page==='Onboarding'" :settings="draft.settings" :source="draft.source" :dirty="dirty" :samples="samples" :verification-issue="verificationIssue"
                :workspace="workspace" :link="link" :config="config" :checks="checks" :actor="actor"
                :roles="report?.members.find(m=>m.id===actor)?.roleIds ?? []" @saved="draft.source=$event; emit('refresh')" />
              <KeepAlive v-else-if="page==='Permissions' && session && (report || checking)" :key="auditVersion">
                <AccessReport v-if="report" :report="report" :actor="actor"
                  :config="config" :session="session" :findings="sessionState.findings!.findings" />
              </KeepAlive>
              <div v-else-if="checking" class="admin-box">
                <h3><Shield/>{{ tr('Exercise on hold') }}</h3>
                <p>{{ tr('Records and actions are hidden during this check. Your progress and unfinished forms stay in this tab.') }}</p>
              </div>
              <p v-else-if="unverified" role="alert">{{ blockedReason }} {{ tr('Reload valid permissions to resume the exercise.') }}</p>
              <p v-else-if="!paused && (!session || !profile)">{{ tr('Check the sample members in config/permissions.json and reload.') }}</p>
            </template>
            <KeepAlive :key="actor + ':' + generation">
              <Practice v-if="!paused && session && profile && page!=='Administration' && page!=='Onboarding' && page!=='Permissions'"
                :modules="switches" :blocked-reason="blockedReason" :session="session"
                :actor="actor" :staff="profile.staff" :muted="!!muted" :page="page" :revision="revision"
                :config="config" @changed="revision++" @go="page=$event"/>
            </KeepAlive>
          </template>
        </div>
      </div>
      <footer class="line">{{ tr('Offline only') }}
        <button v-if="dirty && page!=='Onboarding'" @click="page='Onboarding'">{{ tr('Unsaved onboarding draft') }} <ArrowRight/></button>
        <span v-else-if="dirty">{{ tr('Community edits unsaved') }}</span>
        <span v-else-if="canBackUp">{{ paused ? 'Progress can save or export the paused exercise.' : 'Save via Progress before leaving or editing the layout.' }}</span>
        <span v-else-if="backupProfiles.length">{{ tr('Choose an eligible staff profile to back up progress.') }}</span>
        <span v-else-if="session && !checking">{{ tr('No eligible staff profile for backups.') }}</span>
      </footer>
    </div>
  </div>
</template>
