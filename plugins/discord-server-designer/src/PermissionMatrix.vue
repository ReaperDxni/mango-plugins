<script setup lang="ts">
import { useLocale } from './locale'
import { computed, ref, watch } from 'vue'
import { Check, Minus, Volume2 } from '@lucide/vue'
import type { PermissionReport, ChannelFlag } from '../engine/core/permissions.ts'
import { audio, type Config } from './model'

const tr = useLocale()
const props = defineProps<{ report: PermissionReport; config: Config }>()
const flags = {
  ViewChannel: 'View channel', ReadMessageHistory: 'Read history', SendMessages: 'Send messages',
  Connect: 'Join voice or stage', Speak: 'Speak', RequestToSpeak: 'Request to speak',
  EmbedLinks: 'Embed links', SendMessagesInThreads: 'Reply in threads',
  CreatePublicThreads: 'Create public threads', CreatePrivateThreads: 'Create private threads',
  ManageThreads: 'Manage threads',
} satisfies Record<ChannelFlag, string>
const flag = ref<ChannelFlag>('ViewChannel')
const different = ref(false)
const selected = ref<{ channel: string; member: string }>()
watch([flag, different], () => { selected.value = undefined })
const rows = computed(() => {
  const groups = new Map(props.config.categories.flatMap(c => c.channels.map(ch => [ch.id, c.name] as const)))
  // The evaluator emits the same channel order for every profile, including the bot.
  return props.report.members[0]!.channels.flatMap((channel, i) => {
    if (!channel.permissions[flag.value]) return []
    const cells = props.report.members.map(m => ({ member: m.id, ...m.channels[i]!.permissions[flag.value]! }))
    if (different.value && cells.every(c => c.allowed === cells[0]!.allowed)) return []
    return [{ id: channel.channelId, voice: audio(channel.type), name: channel.name, group: groups.get(channel.channelId), cells }]
  })
})
const detail = computed(() => {
  const row = rows.value.find(r => r.id === selected.value?.channel)
  const cell = row?.cells.find(c => c.member === selected.value?.member)
  return row && cell ? { row, cell } : undefined
})
</script>
<template>
  <div class="admin-box">
    <div class="line admin-actions">
      <label class="line">{{ tr('Permission') }}
        <select v-model="flag"><option v-for="(label,key) in flags" :key="key" :value="key">{{ label }}</option></select>
      </label>
      <label class="line"><input type="checkbox" v-model="different">{{ tr('Differences only') }}</label>
    </div>
    <p aria-live="polite">
      <template v-if="detail">
        <b>{{ detail.cell.member }} · {{ detail.row.group }} / {{ detail.row.name }}</b> ·
        {{ detail.cell.allowed ? 'Allow' : 'Deny' }} · {{ detail.cell.reason }}
      </template>
      <template v-else-if="rows.length">{{ tr('Select a cell to see why access is allowed or denied.') }}</template>
      <template v-else>{{ different ? 'No differences for this permission.' : 'No channels support this permission.' }}</template>
    </p>
    <div v-if="rows.length" class="scroll matrix">
      <table :aria-label="flags[flag]">
        <thead><tr><th scope="col">{{ tr('Channel') }}</th><th v-for="m in report.members" :key="m.id" scope="col">{{ m.id }}</th></tr></thead>
        <tbody>
          <tr v-for="(row,i) in rows" :key="row.id">
            <th scope="row"><small v-if="rows[i-1]?.group!==row.group">{{ row.group }}</small><Volume2 v-if="row.voice" :aria-label="tr('Voice')" /><template v-else>#</template>{{ row.name }}</th>
            <td v-for="cell in row.cells" :key="cell.member">
              <button :class="cell.allowed?'allow':'deny'" :title="cell.reason"
                :aria-label="[cell.member, row.group, row.name, cell.allowed?'Allow':'Deny'].join(' · ')"
                :aria-pressed="selected?.channel===row.id && selected.member===cell.member"
                @click="selected={channel:row.id,member:cell.member}">
                <Check v-if="cell.allowed"/><Minus v-else/>
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
