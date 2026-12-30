<script setup lang="ts">
import { useLocale } from './locale'
import { computed, ref, watch } from 'vue'
import { compareRoleAccess, type PermissionReport } from '../engine/core/permissions.ts'
import type { Finding } from '../engine/core/security.ts'
import type { Session } from './administration'
import type { Config } from './model'
import PermissionMatrix from './PermissionMatrix.vue'
const tr = useLocale()
const comparing = ref(false)
const props = defineProps<{ report: PermissionReport; findings: Finding[]; config: Config; actor: string; session: Session }>()
const bot = ref(false)
const visibleOnly = ref(true)
const role = ref('')
watch(() => props.actor, () => { bot.value = false })
const member = computed(() => props.report.members.find(m => m.id === props.actor && !bot.value) ?? props.report.members[0]!)
const visible = computed(() => member.value.channels.filter(c => c.permissions.ViewChannel?.allowed))
const changes = computed(() => {
  if (!props.config.roles.some(r => r.id === role.value) || member.value.id === 'bot') return
  return compareRoleAccess(props.config, props.session.current(), member.value.id, role.value, props.session.threads)
})
function name(id: string) {
  return props.config.roles.find(r => r.id === id)?.name ?? member.value.channels.find(c => c.channelId === id)?.name ?? id
}
</script>
<template>
  <div class="line admin-actions">
    <button :class="comparing?'outline':'primary'" :aria-pressed="!comparing" @click="comparing=false">{{ tr('View as') }}</button>
    <button :class="comparing?'primary':'outline'" :aria-pressed="comparing" @click="comparing=true">{{ tr('Compare profiles') }}</button>
  </div>
  <PermissionMatrix v-if="comparing" :report="report" :config="config" />
  <div v-else class="admin-box">
    <h3>{{ tr('View as') }} {{ member.id }}</h3>
    <p>{{ member.roleIds.map(name).join(' · ') || '@everyone' }} · {{ visible.length }} {{ tr('of') }} {{ member.channels.length }} {{ tr('channels visible') }}</p>
    <div class="line admin-actions">
      <label class="line"><input type="checkbox" v-model="bot">{{ tr('View as bot') }}</label>
      <label class="line"><input type="checkbox" v-model="visibleOnly">{{ tr('Visible only') }}</label>
    </div>
    <details v-for="channel in visibleOnly ? visible : member.channels" :key="channel.channelId">
      <summary>#{{ channel.name }} · {{ !channel.permissions.ViewChannel?.allowed ? 'Hidden' :
        channel.permissions.Connect ? (channel.permissions.Connect.allowed ? 'Can join' : 'Cannot join') :
        (channel.permissions.SendMessages?.allowed ? 'Can post' : 'Read only') }}</summary>
      <p v-for="(decision, key) in channel.permissions" :key="key"><b :class="decision?.allowed?'valid':'warn'">{{ key }} · {{ decision?.allowed?'Allow':'Deny' }}</b> · {{ decision?.reason }}</p>
      <div v-for="thread in channel.threads" :key="thread.id"><b>{{ thread.id }}</b>
        <p v-for="(decision,key) in thread.permissions" :key="key">{{ key }} · {{ decision.allowed?'Allow':'Deny' }} · {{ decision.reason }}</p>
      </div>
    </details>
  </div>
  <div v-if="!comparing && member.id!=='bot'" class="admin-box">
    <label>{{ tr('Preview adding a role') }}<select v-model="role"><option value="">{{ tr('Choose role') }}</option>
      <option v-for="r in config.roles" :key="r.id" :value="r.id">{{ r.name }}</option>
    </select></label>
    <template v-if="changes">
      <p>{{ changes.assignment.allowed ? 'Bot can assign' : 'Bot blocked' }} · {{ changes.assignment.reason }}</p>
      <p>{{ changes.alreadyAssigned ? 'Already assigned' : changes.changes.length+' hypothetical changes' }}</p>
      <p v-for="(change,i) in changes.changes" :key="i">{{ name(change.id) }} · {{ change.permission }} → {{ change.after.allowed ? 'Allow' : 'Deny' }}</p>
    </template>
  </div>
  <div class="admin-box">
    <h3>{{ tr('Access review ·') }} {{ findings.length }} {{ findings.length===1 ? 'finding' : 'findings' }}</h3>
    <small>{{ tr('Based on the layout and sample settings before practice actions.') }}</small>
    <div v-for="(f,i) in findings" :key="i"><b class="warn">{{ f.severity }} · {{ name(f.target) }}</b>
      <p>{{ f.message }} {{ f.recommendation }}</p><small>{{ f.subjects.join(' · ') }}</small>
    </div>
  </div>
</template>
