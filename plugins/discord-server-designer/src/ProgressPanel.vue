<script setup lang="ts">
import { useLocale } from './locale'
import { onMounted, ref, shallowRef, watch } from 'vue'
import { Download, Upload, Save, X, History } from '@lucide/vue'
import type { BotConfig } from '../engine/core/bot.ts'
import { practiceByteLimit } from '../engine/practice-session.ts'
import { demo, problem, simulation, type Samples, type Session } from './administration'
import { digest } from './workspace'
import { downloadJson } from './download'
import type { Config } from './model'
import type { ProgressStore } from './projects'

const tr = useLocale()
const props = defineProps<{
  checking?: boolean; backupOnly?: boolean; policy: BotConfig['modules']; config: Config; identity: string; session: Session; samples?: Samples; store?: ProgressStore
}>()
const emit = defineEmits<{ close: []; importing: [active: boolean]; restore: [session: Session] }>()
const dialog = ref<HTMLDialogElement>()
const picker = ref<HTMLInputElement>()
const selectedFile = shallowRef<File>()
const saved = shallowRef<{ source: string; revision: number } | null>()
const candidate = shallowRef<Session>()
const reviewHeading = ref<HTMLElement>()
watch(candidate, next => {
  if (next) reviewHeading.value?.focus()
}, { flush:'post' })
const confirmation = ref<'replace' | 'remove' | ''>('')
const busy = ref(false)
const status = ref('')
const error = ref('')
let key = ''

onMounted(async () => {
  dialog.value?.showModal()
  if (!props.store) return
  try {
    key = await digest(props.identity)
    if (dialog.value?.open) saved.value = await props.store.read(key)
  } catch { error.value = 'Local save unavailable. You can still import or export a file.' }
})

async function write(remove = false) {
  if (!dialog.value?.open || (props.backupOnly && remove) || busy.value || !props.store || saved.value === undefined) return
  busy.value = true
  status.value = error.value = confirmation.value = ''
  try {
    const source = remove ? null : props.session.progress.serialize()
    const revision = await props.store.write(key, source, saved.value?.revision ?? 0)
    saved.value = source === null ? null : { source, revision }
    status.value = remove ? 'Local save removed. Current exercise unchanged.' : 'Progress saved in Mango.'
  } catch {
    error.value = 'Save failed or changed in another window. Export a copy and reopen Progress.'
  } finally { busy.value = false }
}
function exportProgress() {
  if (!dialog.value?.open || busy.value) return
  downloadJson('simulation.json', props.session.progress.serialize())
}
function restore(event: MouseEvent) {
  if (!dialog.value?.open || props.backupOnly || busy.value || !candidate.value) return
  if (!(event.currentTarget instanceof Node) || !dialog.value.contains(event.currentTarget)) return
  emit('restore', candidate.value)
}
function review(source: string) {
  if (!dialog.value?.open || props.backupOnly) return
  status.value = error.value = ''
  try { candidate.value = simulation(props.config, props.samples ?? demo(props.config), source, props.policy) }
  catch (e) { error.value = problem(e) }
}
function pickFile() {
  if (!dialog.value?.open || props.backupOnly || busy.value || !picker.value) return
  emit('importing', true)
  picker.value.click()
}
function cancelReview() {
  candidate.value = undefined
  selectedFile.value = undefined
  emit('importing', false)
}
function selectFile() {
  const file = picker.value?.files?.[0]
  if (!file || props.backupOnly || busy.value) return
  picker.value!.value = ''
  emit('importing', true)
  selectedFile.value = file
}

// The native picker may deliver its change event before or after focus returns.
// Keep its input mounted, but never keep a review or read result across a check.
watch([() => props.checking, selectedFile], async ([checking, file], _, cleanup) => {
  const panel = dialog.value
  if (!panel) return
  if (checking) {
    panel.close()
    candidate.value = undefined
    return
  }
  if (!panel.open) {
    if (!panel.parentElement?.getClientRects().length || document.querySelector('dialog[open]')) {
      emit('close')
      return
    }
    panel.showModal()
  }
  if (!file) return
  status.value = error.value = ''
  if (file.size > practiceByteLimit) {
    error.value = 'Simulation file exceeds 800 KB.'
    cancelReview()
    return
  }
  let current = true
  busy.value = true
  cleanup(() => {
    current = false
    busy.value = false
  })
  try {
    const bytes = await file.arrayBuffer()
    if (current) review(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    if (current) error.value = 'Cannot open this file as UTF-8.'
  } finally {
    if (current) {
      busy.value = false
      if (!candidate.value) cancelReview()
    }
  }
}, { flush:'post' })
</script>

<template>
  <dialog ref="dialog" class="progress-panel" :aria-label="tr('Simulation progress')" @cancel.prevent="!busy && emit('close')">
    <input v-if="!backupOnly" ref="picker" hidden type="file" accept=".json,application/json" @change="selectFile" @cancel.stop="cancelReview"/>
    <template v-if="!checking">
      <div class="line"><h2>{{ tr('Simulation progress') }}</h2><span class="space"/>
        <button :title="tr('Close progress')" :disabled="busy" @click="emit('close')"><X/></button>
      </div>
      <p v-if="backupOnly">{{ tr('Backup only. This exercise uses the previous profiles. Restoring it requires a matching roster.') }}</p>
      <p>{{ tr('Includes all profiles, private tickets, cases, signups, votes and applications. Keep backups private.') }}</p>
      <div v-if="candidate" class="admin-box">
        <h3 ref="reviewHeading" tabindex="-1">{{ tr('Replace the current exercise?') }}</h3>
        <p>{{ candidate.progress.count }} {{ tr('saved') }} {{ candidate.progress.count===1 ? 'action' : 'actions' }} {{ tr('· Clock +') }}{{ candidate.cases.minute }} {{ tr('min') }}</p>
        <p>{{ tr('Unsaved activity and unfinished exercise forms will be lost. The local save stays unchanged.') }}</p>
        <div class="line admin-actions">
          <button class="outline" @click="cancelReview">{{ tr('Cancel') }}</button>
          <button class="primary" @click="restore">{{ tr('Restore simulation') }}</button>
        </div>
      </div>
      <div v-else-if="confirmation" class="admin-box">
        <h3>{{ confirmation==='remove' ? 'Remove the local save?' : 'Replace the local save?' }}</h3>
        <p>{{ tr('The previous save will be lost. Your current exercise stays open.') }}</p>
        <div class="line admin-actions">
          <button class="outline" @click="confirmation=''">{{ tr('Cancel') }}</button>
          <button class="primary" @click="write(confirmation==='remove')">{{ tr('Confirm') }} {{ confirmation }}</button>
        </div>
      </div>
      <template v-else>
        <div class="admin-box">
          <h3>{{ config.server.name }}</h3>
          <p>{{ session.progress.count }} {{ session.progress.count===1 ? 'action' : 'actions' }} {{ tr('· Clock +') }}{{ session.cases.minute }} {{ tr('min') }}</p>
          <div v-if="store && saved!==undefined" class="line admin-actions">
            <button class="primary" :disabled="busy" @click="saved ? confirmation='replace' : write()"><Save/>{{ tr('Save locally') }}</button>
            <button v-if="saved && !backupOnly" class="outline" :disabled="busy" @click="review(saved.source)"><History/>{{ tr('Resume saved') }}</button>
          </div>
          <small v-if="store">{{ tr('One manual save per linked or local project on this device.') }}</small>
        </div>
        <div class="line admin-actions">
          <button class="outline" :disabled="busy" @click="exportProgress"><Download/>{{ tr('Export simulation') }}</button>
          <button v-if="!backupOnly" class="outline" :disabled="busy" @click="pickFile"><Upload/>{{ tr('Import simulation') }}</button>
        </div>
        <button v-if="saved && !backupOnly" class="danger" :disabled="busy" @click="confirmation='remove'">{{ tr('Remove local save') }}</button>
      </template>
      <p v-if="status" role="status" class="valid">{{ status }}</p>
      <p v-if="error" role="alert" class="warn">{{ error }}</p>
    </template>
  </dialog>
</template>
