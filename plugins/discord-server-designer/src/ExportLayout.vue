<script setup lang="ts">
import { useLocale } from './locale'
import { computed, nextTick, ref, watch } from 'vue'
import {
  ArrowRight,
  Check,
  CircleCheck,
  Copy,
  Download,
  Files,
  Folder,
  Shield,
  TriangleAlert,
  WandSparkles,
} from '@lucide/vue'
import { downloadJson } from './download'
import { format, legacyIssues, toLegacy, type Config } from './model'
import { prepareSetup } from './setupCopy'
import { setupIssues } from './setupIssues'
import { kinds, labels } from './icons'
import type { Workspace } from './workspace'

const tr = useLocale()
const props = defineProps<{ config: Config; workspace?: Workspace; startWithCopy: boolean }>()
defineEmits<{ edit: [id: string] }>()
const modes = {
  complete: { label: 'Version 1 JSON (complete)', file: 'discord-server.json' },
  setup: { label: 'CC setup copy (V1)', file: 'discord-cc-setup.json' },
  legacy: { label: 'Legacy JSON', file: 'discord-legacy.json' },
}
const mode = ref<keyof typeof modes>(props.startWithCopy ? 'setup' : 'complete')
const selector = ref<HTMLSelectElement>()
const writing = ref(false)
const filename = ref('server-' + crypto.randomUUID() + '.json')
const notice = ref('')
const error = ref('')
const edits = ref(new Map<string, string>())
const accepted = ref(false)
const blockers = computed(() => legacyIssues(props.config))
const limitations = computed(() => setupIssues(props.config))
const review = computed(() => (mode.value === 'setup' ? prepareSetup(props.config, edits.value) : undefined))
const counts = computed(() => {
  const rows = review.value?.changes ?? []
  return [
    [rows.filter((row) => row.proposed !== undefined).length, 'rename'],
    [rows.filter((row) => row.toText).length, 'type change'],
    [rows.filter((row) => row.omitTopic).length, 'omitted topic'],
  ]
    .filter(([n]) => n)
    .map(([n, label]) => n + ' ' + label + (n === 1 ? '' : 's'))
    .join(' · ')
})
const output = computed(() => {
  if (mode.value === 'complete') return format(props.config)
  if (mode.value === 'legacy') return blockers.value.length ? undefined : toLegacy(props.config)
  const plan = review.value
  return plan?.copy && (!plan.changes.length || accepted.value) ? format(plan.copy) : undefined
})
const itemLabels = { ...labels, category: 'Category', role: 'Role' }
const icons = { ...kinds, category: Folder, role: Shield }
function update(id: string, event: Event) {
  edits.value.set(id, (event.target as HTMLInputElement).value)
}
watch(
  [review, mode],
  () => {
    accepted.value = false
    error.value = notice.value = ''
  },
  { flush: 'sync' },
)
watch(
  () => props.config,
  () => {
    edits.value.clear()
    accepted.value = false
    error.value = notice.value = ''
  },
)
async function switchToCopy() {
  mode.value = 'setup'
  await nextTick()
  selector.value?.focus()
}
async function copy() {
  const text = output.value
  if (!text) return
  error.value = notice.value = ''
  try {
    await navigator.clipboard.writeText(text)
    if (text === output.value) notice.value = 'JSON copied.'
  } catch {
    if (text === output.value) error.value = 'Clipboard unavailable. Select and copy the JSON below.'
  }
}
async function saveWorkspace() {
  const text = output.value
  if (writing.value || !filename.value || !props.workspace || !text) return
  writing.value = true
  error.value = notice.value = ''
  try {
    await props.workspace.save(filename.value, text)
    notice.value = 'Saved ' + filename.value
    filename.value = ''
  } catch {
    error.value = 'Could not create the file. Check the active project and write access.'
  } finally {
    writing.value = false
  }
}
</script>

<template>
  <label
    >Format
    <select ref="selector" autofocus v-model="mode" :disabled="writing">
      <option v-for="(entry, key) in modes" :key="key" :value="key">{{ tr(entry.label) }}</option>
    </select>
  </label>
  <template v-if="review">
    <div class="cc-summary">
      <div class="line" v-if="review.copy">
        <CircleCheck class="valid" />
        <b>{{
          review.changes.length
            ? accepted
              ? 'Setup copy ready'
              : 'Ready for review'
            : 'No adjustments needed'
        }}</b>
      </div>
      <div v-else class="line"><TriangleAlert class="warn" /><b>{{ tr('Setup copy blocked') }}</b></div>
      <p v-if="counts">{{ counts }}</p>
      <p>
        {{ tr('The copy keeps IDs, order and category access. Your original layout and linked files stay unchanged.') }}
      </p>
    </div>
    <div class="cc-blockers scroll" v-if="review.blocked.length">
      <p>
        {{ tr('These items need a decision in the editor. No channels or access limits will be removed automatically.') }}
      </p>
      <div class="line" v-for="issue in review.blocked" :key="issue.id ?? issue.reason">
        <p>{{ issue.reason }}</p>
        <button type="button" class="outline" v-if="issue.id" @click="$emit('edit', issue.id)">{{ tr('Edit') }}</button>
      </div>
    </div>
    <template v-if="review.changes.length">
      <div class="line cc-heading">
        <small>{{ tr('Original → CC setup copy') }}</small>
        <button v-if="edits.size" type="button" :disabled="writing" @click="edits.clear()">
          {{ tr('Reset names') }}
        </button>
      </div>
      <div class="cc-list scroll" tabindex="0" :aria-label="tr('Setup changes')" role="region">
        <section v-for="row in review.changes" :key="row.id" class="cc-row">
          <div>
            <small>{{ itemLabels[row.kind] }}{{ row.parent ? ' · ' + row.parent : '' }}</small>
            <div class="line">
              <component :is="icons[row.kind]" /><bdi>{{ row.name }}</bdi>
            </div>
            <small class="cc-id">{{ row.id }}</small>
          </div>
          <ArrowRight />
          <div>
            <input
              v-if="row.proposed !== undefined"
              :aria-label="'Setup name for ' + row.name + ' · ' + row.id"
              :value="row.proposed"
              maxlength="100"
              :aria-invalid="!!row.problem"
              :placeholder="tr('Enter a setup name')"
              :disabled="writing"
              @input="update(row.id, $event)"
              @keydown.enter.prevent
            />
            <small v-if="row.problem" class="warn">{{ row.problem }}</small>
            <small v-if="row.toText" class="warn">{{ tr('Announcement becomes a text channel') }}</small>
            <small v-if="row.omitTopic" class="warn">{{ tr('Channel topic omitted') }}</small>
          </div>
        </section>
      </div>
    </template>
    <p v-if="review.changes.some((row) => row.problem)" class="warn" role="alert">
      {{ tr('Fix the highlighted names before exporting.') }}
    </p>
    <template v-if="review.copy">
      <p>
        {{ tr('CC matches existing resources by name. Check the target roles and channels before setup. This check is offline.') }}
      </p>
      <label class="line" v-if="review.changes.length">
        <input type="checkbox" v-model="accepted" :disabled="writing" />
        {{ tr('I reviewed these changes for the setup copy.') }}
      </label>
    </template>
  </template>
  <template v-else-if="mode === 'legacy'">
    <p>
      {{ tr('Legacy JSON omits the server name and internal IDs. Reimport generates new IDs. Empty lists and default settings are implicit.') }}
    </p>
    <div v-if="blockers.length" class="alert">
      {{ tr('Legacy export blocked. Use version 1 to keep these features.') }}
      <ul>
        <li v-for="item in blockers" :key="item">{{ item }}</li>
      </ul>
    </div>
  </template>
  <template v-else>
    <p>
      {{ tr('Includes layout, channel names and IDs. Local artwork, role badges and message drafts stay in Design studio.') }}
    </p>
    <div class="cc-intro" v-if="limitations.length">
      <details class="setup-notes">
        <summary>
          {{ tr('CC setup ·') }} {{ limitations.length }} {{ limitations.length === 1 ? 'limitation' : 'limitations' }}
        </summary>
        <ul>
          <li v-for="(issue, i) in limitations" :key="i">{{ issue }}</li>
        </ul>
      </details>
      <button type="button" class="outline" :disabled="writing" @click="switchToCopy">
        <WandSparkles />{{ tr('Prepare CC copy') }}
      </button>
    </div>
    <div v-else class="line valid"><Check />{{ tr('Fits the CC creation command') }}</div>
  </template>
  <template v-if="output">
    <details v-if="review" class="setup-notes">
      <summary>{{ tr('Preview setup JSON') }}</summary>
      <textarea class="code" :aria-label="tr('Export preview')" readonly rows="8" :value="output" />
    </details>
    <textarea v-else class="code" :aria-label="tr('Export preview')" readonly rows="9" :value="output" />
    <div class="line cc-actions">
      <button type="button" class="outline" @click="copy"><Copy />{{ tr('Copy JSON') }}</button>
      <button type="button" class="primary" @click="downloadJson(modes[mode].file, output)">
        <Download />{{ tr(review ? 'Download setup copy' : 'Download JSON') }}
      </button>
    </div>
    <template v-if="workspace && filename">
      <p>{{ tr('Create') }} {{ filename }} in {{ workspace.root }}</p>
      <button type="button" class="outline" :disabled="writing" @click="saveWorkspace">
        <Files />{{ tr('Save to workspace') }}
      </button>
    </template>
    <p role="status" v-if="notice">{{ notice }}</p>
    <div role="alert" v-if="error" class="alert">{{ error }}</div>
  </template>
</template>
