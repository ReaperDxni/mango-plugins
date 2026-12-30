<script setup lang="ts">
import { useLocale } from './locale'
import { nextTick, onMounted, ref, shallowRef } from 'vue'
import { createCheckpoint, previewRestore, validateCheckpoint, type Checkpoint } from './checkpoints'
import { InputError, type Config } from './model'
import type { Project, Storage } from './projects'

const tr = useLocale()
const props = defineProps<{ project: Project; store: Storage['checkpoints'] }>()
const emit = defineEmits<{ restore: [config: Config] }>()
const name = ref('')
const points = shallowRef<Checkpoint[]>([])
const selected = shallowRef<Checkpoint>()
const changes = ref<string[]>([])
const busy = ref(true)
const warning = ref('')
const status = ref('')
const failed = ref(false)
const panel = ref<HTMLElement>()
function focusAfter(selector: string) {
  nextTick(() => panel.value?.querySelector<HTMLElement>(selector)?.focus())
}
function cancelReview() {
  const index = points.value.indexOf(selected.value!)
  selected.value = undefined
  focusAfter(`[data-review="${index}"]`)
}

onMounted(async () => {
  try {
    const valid: Checkpoint[] = []
    for (const raw of await props.store.list(props.project.id)) {
      try { valid.push(validateCheckpoint(raw, props.project.id)) }
      catch { warning.value = 'Some checkpoints are invalid and cannot be restored.' }
    }
    points.value = valid.sort((a,b) => b.createdAt.localeCompare(a.createdAt))
  } catch {
    warning.value = 'Could not load checkpoints. Reopen this panel to retry.'
  } finally { busy.value = false }
})

async function save() {
  if (busy.value || !name.value.trim()) return
  busy.value = true
  status.value = ''
  failed.value = false
  focusAfter('input')
  try {
    const point = createCheckpoint(props.project, name.value)
    await props.store.add(point)
    points.value = [point, ...points.value]
    name.value = ''
    status.value = 'Checkpoint saved locally.'
  } catch (error) {
    failed.value = true
    status.value = error instanceof InputError ? error.message : 'Could not save this checkpoint. Check available storage.'
  } finally { busy.value = false }
}

function review(point: Checkpoint) {
  status.value = ''
  changes.value = previewRestore(props.project, point).changes
  selected.value = point
  focusAfter('h3')
}

function restore() {
  if (!selected.value || !changes.value.length) return
  emit('restore', previewRestore(props.project, selected.value).config)
}
</script>

<template>
  <div ref="panel" class="checkpoint-panel">
    <small>{{ tr('Local draft ·') }} {{ project.name }}</small>
    <template v-if="selected">
      <h3 tabindex="-1">{{ tr('Restore “') }}{{ selected.name }}”?</h3>
      <small>{{ new Date(selected.createdAt).toLocaleString() }}</small>
      <template v-if="changes.length">
        <b>{{ tr('Changes to the current draft (') }}{{ changes.length }})</b>
        <div class="scroll bulk-review" tabindex="0">
          <section v-for="(change,index) in changes" :key="index">{{ change }}</section>
        </div>
        <p>{{ tr('This replaces the local server layout. Workspace files stay unchanged. You can undo this edit.') }}</p>
      </template>
      <p v-else>{{ tr('No differences from the current draft.') }}</p>
      <div class="line">
        <button type="button" class="outline" @click="cancelReview">{{ tr('Cancel') }}</button>
        <span class="space" />
        <button type="button" class="primary" :disabled="!changes.length" @click="restore">{{ tr('Confirm restore') }}</button>
      </div>
    </template>
    <template v-else>
      <label>{{ tr('Checkpoint name') }}
        <input autofocus v-model="name" maxlength="100" :placeholder="tr('Before reorganizing channels')" @keydown.enter.prevent="save" />
      </label>
      <button type="button" class="primary" :disabled="busy || !name.trim()" @click="save">{{ tr('Save checkpoint') }}</button>
      <p v-if="warning" role="alert">{{ warning }}</p>
      <p v-if="status" :role="failed ? 'alert' : 'status'" >{{ status }}</p>
      <b>{{ tr('Saved checkpoints (') }}{{ points.length }})</b>
      <p v-if="busy">{{ tr('Working…') }}</p>
      <p v-else-if="!points.length && !warning">{{ tr('No checkpoints in this project yet.') }}</p>
      <div v-if="points.length" class="scroll bulk-review">
        <section class="line" v-for="(point,index) in points" :key="point.id">
          <div class="space">{{ point.name }}<br><small>{{ new Date(point.createdAt).toLocaleString() }}</small></div>
          <button type="button" class="outline" :disabled="busy" :data-review="index" :aria-description="point.name + ' · ' + new Date(point.createdAt).toLocaleString()" @click="review(point)">{{ tr('Review') }}</button>
        </section>
      </div>
    </template>
  </div>
</template>
