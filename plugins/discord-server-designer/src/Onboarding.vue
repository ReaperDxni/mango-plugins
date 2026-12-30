<script setup lang="ts">
import { useLocale } from './locale'
import { downloadJson } from './download'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Download, FileCheck, Bot } from '@lucide/vue'
import type { BotConfig } from '../engine/core/bot.ts'
import { parseCommunity, previewWelcomeTemplate, planVerification, restrictedRole, type Community } from '../engine/community/index.ts'
import { privilegedRole, problem, publicChannels, validateSettings, type Samples } from './administration'
import type { Config } from './model'
import type { Workspace, Link } from './workspace'

const tr = useLocale()
const props = defineProps<{
  checking?: boolean; paused?: boolean; modules?: BotConfig['modules']; blockedReason?: string
  settings: Community; config: Config; actor: string; roles: string[]; workspace?: Workspace; link?: Link
  source?: string; dirty: boolean; checks: string[]; samples?: Samples; verificationIssue: string
}>()
const emit = defineEmits<{ saved: [value: string] }>()
const channels = computed(() => publicChannels(props.config))
const managed = computed(() => !!props.modules || !!props.blockedReason)
const ruleRequired = computed(() => props.modules?.verification === true)
const missingRule = computed(() => ruleRequired.value && !props.settings.verification)
const reference = ref('')
const template = ref<HTMLTextAreaElement>()
const review = ref<HTMLElement>()
function insert(token: string) {
  const field = template.value
  if (!field || saving.value) return
  const prefix = field.value.slice(0,field.selectionStart)
  const text = (/\S$/.test(prefix) ? ' ' : '') + '{' + token + '}'
  if (field.value.length - (field.selectionEnd-field.selectionStart) + text.length > field.maxLength) {
    error.value = 'Shorten the message before adding another placeholder.'
    return
  }
  field.setRangeText(text, field.selectionStart, field.selectionEnd, 'end')
  props.settings.welcome.template = field.value
  field.focus()
}
const changes = computed(() => {
  if (props.source===undefined) return []
  const before = parseCommunity(props.source)
  const after = props.settings
  const rows:string[] = []
  const channel = (id:string) => '#' + (channels.value.find(c=>c.id===id)?.name ?? id)
  const role = (id:string) => props.config.roles.find(r=>r.id===id)?.name ?? id
  if (before.welcome.template !== after.welcome.template) rows.push('Replace the welcome message.')
  if (before.welcome.channelId !== after.welcome.channelId)
    rows.push('Set the welcome destination to ' + channel(after.welcome.channelId) + '.')
  if (before.verification && !after.verification) rows.push(managed.value ? 'Remove the verification rule.' : 'Turn off verification.')
  if (after.verification && (before.verification?.roleId !== after.verification.roleId ||
    before.verification?.rulesChannelId !== after.verification.rulesChannelId))
    rows.push('Set the verification rule to ' + channel(after.verification.rulesChannelId) + ' and the ' + role(after.verification.roleId) + ' role.')
  return rows
})
const accepted = ref(false)
const reviewing = ref(false)
onBeforeUnmount(() => { reviewing.value = false })
watch(reviewing, open => {
  if (open) nextTick(() => review.value?.scrollIntoView({block:'start'}))
})
const saving = ref(false)
const status = ref('')
const error = ref('')
const preview = computed(() => {
  try {
    return previewWelcomeTemplate(props.config, props.settings, props.actor || 'Member')
  } catch { return undefined }
})
const verification = computed(() => {
  try {
    if (props.checking || props.paused || props.blockedReason || props.verificationIssue) return
    return planVerification(props.config, props.settings, { accepted: accepted.value, bot: false, roleIds: props.roles }, props.modules)
  } catch { return undefined }
})
const output = computed(() => {
  try { return validateSettings(props.config, props.settings) } catch { return '' }
})
watch([() => props.settings, () => props.config, ruleRequired], () => {
  reviewing.value = false
  error.value = status.value = ''
}, { deep: true })
watch([() => props.checking, () => props.blockedReason], () => {
  reviewing.value = false
})
watch([() => props.actor, () => props.settings.verification, () => props.modules?.verification,
  () => props.paused, () => props.blockedReason, () => props.verificationIssue], () => { accepted.value = false }, { deep: true })
function restricted(id: string) {
  return restrictedRole(props.config, id) || !!(props.samples && privilegedRole(props.samples, id))
}
function toggle() {
  if (props.checking || saving.value || (props.settings.verification && ruleRequired.value)) return
  if (props.settings.verification) delete props.settings.verification
  else props.settings.verification = { rulesChannelId: channels.value[0]?.id ?? '',
    roleId: props.config.roles.find(r => !restricted(r.id))?.id ?? '' }
}
const canExport = computed(() => !props.checking && !!output.value && !missingRule.value)
const canReview = computed(() => canExport.value && props.dirty && !saving.value && !props.verificationIssue)
function toggleReview() {
  if (canReview.value) reviewing.value = !reviewing.value
}
async function save() {
  const value = output.value
  if (!canReview.value || !reviewing.value || !props.workspace || !props.link || props.source === undefined) return
  saving.value = true
  status.value = error.value = ''
  try {
    await props.workspace.saveCommunity(props.link, value, props.source, props.config, () => reviewing.value && !props.checking)
    emit('saved', value)
    status.value = 'Saved and verified config/community.json.'
  } catch (e) { error.value = problem(e) }
  finally { reviewing.value = saving.value = false }
}
function download() {
  if (!canExport.value) return
  downloadJson('community.json', output.value)
}
</script>

<template>
  <p v-if="blockedReason && !checking" class="warn" role="status">{{ tr('Onboarding simulation paused.') }} {{ blockedReason }}</p>
  <div class="admin-grid">
    <div class="admin-box">
      <h3>{{ tr('Welcome message') }}</h3>
      <label>{{ tr('Destination') }}
        <select v-model="settings.welcome.channelId" :disabled="saving">
          <option v-for="c in channels" :key="c.id" :value="c.id">#{{ c.name }}</option>
        </select>
      </label>
      <label>{{ tr('Message template') }}
        <textarea ref="template" v-model="settings.welcome.template" rows="6" maxlength="2000" :disabled="saving" />
      </label>
      <div class="line admin-actions">
        <small>{{ tr('Insert') }}</small>
        <button class="outline" :disabled="saving" @click="insert('member')">{{ tr('Member name') }}</button>
        <button class="outline" :disabled="saving" @click="insert('server')">{{ tr('Server name') }}</button>
      </div>
      <div class="line"><select v-model="reference" :aria-label="tr('Channel reference')">
        <option value="">{{ tr('Link a channel') }}</option>
        <option v-for="c in channels" :key="c.id" :value="c.id">#{{ c.name }}</option>
      </select>
      <button class="outline" :disabled="saving || !reference" @click="insert('channel:'+reference)">{{ tr('Insert') }}</button></div>
    </div>
    <div class="admin-box">
      <h3><Bot />{{ tr('Message preview') }}</h3>
      <p v-if="modules?.welcome===false" role="status">{{ tr('Welcome is disabled in Bot Management. You can edit the template, but simulated joins skip this message.') }}</p>
      <p v-else-if="blockedReason || paused">{{ tr('Template preview only. Simulated joins are paused.') }}</p>
      <template v-if="preview?.status==='preview'">
        <small>#{{ preview.channelName }}</small><div class="admin-message">{{ preview.content }}</div>
        <p v-if="preview.warning">{{ preview.warning }}</p>
      </template>
      <p v-for="issue in checks" :key="issue" class="warn">{{ issue }}</p>
    </div>
    <div class="admin-box">
      <label class="line">
        <input type="checkbox" :checked="!!settings.verification" :disabled="checking || saving || (ruleRequired && !!settings.verification)" @change="toggle">
        {{ tr(managed ? 'Configure verification rule' : 'Enable verification') }}
      </label>
      <p v-if="missingRule" class="warn">{{ tr('The saved verification module requires a rule. Choose a rules channel and member role before saving.') }}</p>
      <small v-else-if="ruleRequired">{{ tr('Disable verification in Bot Management and save that change before removing this rule.') }}</small>
      <small v-else-if="managed">{{ tr('The rule sets the channel and role. Turn on verification separately in Bot Management.') }}</small>
      <template v-if="settings.verification">
        <label>{{ tr('Rules channel') }}<select v-model="settings.verification.rulesChannelId" :disabled="saving">
          <option v-for="c in channels" :key="c.id" :value="c.id">#{{ c.name }}</option>
        </select></label>
        <label>{{ tr('Member role') }}<select v-model="settings.verification.roleId" :disabled="saving">
          <option v-for="r in config.roles" :key="r.id" :value="r.id" :disabled="restricted(r.id)">{{ r.name }}</option>
        </select></label>
        <small>{{ tr('Choose an ordinary member role without management or restricted access.') }}</small>
      </template>
    </div>
    <div class="admin-box">
      <h3>{{ tr('Verification preview') }}</h3>
      <p v-if="blockedReason || paused">{{ tr('Rule acceptance is paused.') }}</p>
      <p v-else-if="modules?.verification===false" role="status">{{ tr('Verification is disabled in Bot Management. Members cannot accept rules or receive the role in this simulation.') }}</p>
      <p v-else-if="verificationIssue" class="warn">{{ tr('Role assignment blocked in this simulation.') }}</p>
      <template v-else-if="verification && verification.status!=='disabled'">
        <label class="line"><input type="checkbox" v-model="accepted">{{ tr('Accept #') }}{{ verification.channelName }} {{ tr('rules as') }} {{ actor || 'Member' }}</label>
        <p>{{ verification.roleName }} · {{ verification.status }}</p>
        <small>{{ tr('Simulation only. This leaves profile roles unchanged.') }}</small>
      </template>
      <p v-else>{{ tr(settings.verification ? 'Check the selected channel and role.' : 'Verification is off.') }}</p>
    </div>
  </div>
  <div ref="review" class="admin-box">
    <h3>{{ tr('Community settings') }}</h3>
    <p>{{ source===undefined ? 'Export a copy to keep your draft. No community file is linked.' : 'Changes stay in this tab until you save config/community.json.' }}</p>
    <p v-if="error" class="warn" role="alert">{{ error }}</p>
    <p v-if="status" class="valid" role="status">{{ status }}</p>
    <div class="line admin-actions">
      <button class="outline" :disabled="!canExport" @click="download"><Download />{{ tr('Export community.json') }}</button>
      <button v-if="source!==undefined" class="primary" :disabled="!canReview" @click="toggleReview">
        <FileCheck />{{ tr(reviewing?'Cancel review':'Review settings') }}
      </button>
    </div>
    <template v-if="reviewing">
      <h3>{{ tr('Review changes') }}</h3>
      <p v-for="change in changes" :key="change">{{ change }}</p>
      <div class="admin-grid">
        <label>{{ tr('Current file') }}<textarea readonly rows="9" :value="source"/></label>
        <label>{{ tr('Proposed settings') }}<textarea readonly rows="9" :value="output"/></label>
      </div>
      <button class="primary" :disabled="!canReview" @click="save">{{ tr('Save reviewed settings') }}</button>
    </template>
  </div>
</template>
