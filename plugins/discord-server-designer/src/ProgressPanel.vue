<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue'
import { Download, Upload, Save, X, History } from '@lucide/vue'
import type { BotConfig } from '../engine/core/bot.ts'
import { practiceByteLimit } from '../engine/practice-session.ts'
import { demo, problem, simulation, type Samples, type Session } from './administration'
import { digest } from './workspace'
import { downloadJson } from './download'
import type { Config } from './model'
import type { ProgressStore } from './projects'

const props = defineProps<{
  backupOnly?: boolean; policy: BotConfig['modules']; config: Config; identity: string; session: Session; samples?: Samples; store?: ProgressStore
}>()
const emit = defineEmits<{ close: []; restore: [session: Session] }>()
const dialog = ref<HTMLDialogElement>()
const picker = ref<HTMLInputElement>()
const saved = shallowRef<{ source: string; revision: number } | null>()
const candidate = shallowRef<Session>()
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
function restore() {
  if (!dialog.value?.open || props.backupOnly || busy.value || !candidate.value) return
  emit('restore', candidate.value)
}
function review(source: string) {
  // A file read may finish after a permission check has closed this dialog.
  if (!dialog.value?.open || props.backupOnly) return
  status.value = error.value = ''
  try { candidate.value = simulation(props.config, props.samples ?? demo(props.config), source, props.policy) }
  catch (e) { error.value = problem(e) }
}
async function loadFile() {
  const file = picker.value?.files?.[0]
  if (!dialog.value?.open || props.backupOnly || !file || busy.value) return
  picker.value!.value = ''
  status.value = error.value = ''
  if (file.size > practiceByteLimit) { error.value = 'Simulation file exceeds 800 KB.'; return }
  busy.value = true
  try { review(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())) }
  catch { error.value = 'Cannot open this file as UTF-8.' }
  finally { busy.value = false }
}
</script>

<template>
  <dialog ref="dialog" class="progress-panel" aria-label="Simulation progress" @cancel.prevent="!busy && emit('close')">
    <div class="line"><h2>Simulation progress</h2><span class="space"/>
      <button title="Close progress" :disabled="busy" @click="emit('close')"><X/></button>
    </div>
    <p v-if="backupOnly">Backup only. This exercise uses the previous profiles. Restoring it requires a matching roster.</p>
    <p>Includes all profiles, private tickets, cases, signups, votes and applications. Keep backups private.</p>
    <div v-if="candidate" class="admin-box">
      <h3>Replace the current exercise?</h3>
      <p>{{ candidate.progress.count }} saved {{ candidate.progress.count===1 ? 'action' : 'actions' }} · Clock +{{ candidate.cases.minute }} min</p>
      <p>Unsaved activity and unfinished exercise forms will be lost. The local save stays unchanged.</p>
      <div class="line admin-actions">
        <button class="outline" @click="candidate=undefined">Cancel</button>
        <button class="primary" @click="restore">Restore simulation</button>
      </div>
    </div>
    <div v-else-if="confirmation" class="admin-box">
      <h3>{{ confirmation==='remove' ? 'Remove the local save?' : 'Replace the local save?' }}</h3>
      <p>The previous save will be lost. Your current exercise stays open.</p>
      <div class="line admin-actions">
        <button class="outline" @click="confirmation=''">Cancel</button>
        <button class="primary" @click="write(confirmation==='remove')">Confirm {{ confirmation }}</button>
      </div>
    </div>
    <template v-else>
      <div class="admin-box">
        <h3>{{ config.server.name }}</h3>
        <p>{{ session.progress.count }} {{ session.progress.count===1 ? 'action' : 'actions' }} · Clock +{{ session.cases.minute }} min</p>
        <div v-if="store && saved!==undefined" class="line admin-actions">
          <button class="primary" :disabled="busy" @click="saved ? confirmation='replace' : write()"><Save/>Save locally</button>
          <button v-if="saved && !backupOnly" class="outline" :disabled="busy" @click="review(saved.source)"><History/>Resume saved</button>
        </div>
        <small v-if="store">One manual save per linked or local project on this device.</small>
      </div>
      <div class="line admin-actions">
        <button class="outline" :disabled="busy" @click="exportProgress"><Download/>Export simulation</button>
        <button v-if="!backupOnly" class="outline" :disabled="busy" @click="picker?.click()"><Upload/>Import simulation</button>
        <input v-if="!backupOnly" ref="picker" hidden type="file" accept=".json,application/json" @change="loadFile"/>
      </div>
      <button v-if="saved && !backupOnly" class="danger" :disabled="busy" @click="confirmation='remove'">Remove local save</button>
    </template>
    <p v-if="status" role="status" class="valid">{{ status }}</p>
    <p v-if="error" role="alert" class="warn">{{ error }}</p>
  </dialog>
</template>
