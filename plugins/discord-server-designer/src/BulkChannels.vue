<script setup lang="ts">
import { computed, ref } from 'vue'
import { labels } from './resourceLabels'
import { previewChannelChanges } from './bulkChannels'
import { accessNames, kinds } from './icons'
import { type Category, type Config, InputError } from './model'
import { find } from './structure'

const props = defineProps<{ config: Config }>()
const emit = defineEmits<{ apply: [config: Config]; cancel: [] }>()
const selected = ref<string[]>([])
const list = ref<HTMLElement>()
function clearSelection() {
  selected.value = []
  list.value?.querySelector<HTMLInputElement>('input')?.focus()
}
const destination = ref('')
const seconds = ref('')
const age = ref('')
const categories = computed(() => props.config.categories)
const firstChannel = computed(() => categories.value.find(c => c.channels.length)?.channels[0])
function displayName(name: string) {
  return name.normalize().trim().replace(/\s+/gu, ' ')
}
function ambiguous(items: { id: string; name: string }[], item: { id: string; name: string }) {
  const name = displayName(item.name)
  return items.some(other => other.id !== item.id && displayName(other.name) === name)
}
const categoryNames = computed(() => new Map(labels(categories.value).map(c => [c.id, c.label])))
function categoryLabel(c: Category) {
  return categoryNames.value.get(c.id) + ' (' + accessNames[c.access] + ')'
}
const invalidSeconds = computed(() => seconds.value !== '' && (!/^\d+$/.test(seconds.value) || Number(seconds.value) > 21600))
const preview = computed(() => {
  if (invalidSeconds.value)
    return { message: 'Enter whole seconds from 0 to 21600 using digits only.' }
  if (!selected.value.length) return { message: 'Select channels to preview changes.' }
  try {
    const { config, changedIds } = previewChannelChanges(props.config, selected.value, {
      categoryId: destination.value || undefined,
      slowmode: seconds.value ? Number(seconds.value) : undefined,
      nsfw: age.value ? age.value === 'on' : undefined,
    })
    if (!changedIds.length) return { message: 'No changes to apply.' }
    const rows = changedIds.map(id => {
      const before = find(props.config, id)
      const after = find(config, id)
      const from = before.channel!
      const to = after.channel!
      const lines = []
      if (before.category!.id !== after.category!.id)
        lines.push(categoryLabel(before.category!) + ' → ' + categoryLabel(after.category!))
      if (from.slowmode !== to.slowmode)
        lines.push('Slowmode ' + (from.slowmode ?? 0) + 's → ' + to.slowmode + 's')
      if (from.nsfw !== to.nsfw)
        lines.push('Age restriction ' + (from.nsfw ? 'on → off' : 'off → on'))
      return { id, name: displayName(from.name), lines }
    })
    return { config, rows }
  } catch (e) {
    return { message: e instanceof InputError ? e.message : 'Could not preview these changes.' }
  }
})
</script>

<template>
  <div class="bulk-grid">
    <div>
      <div class="line">
        <h3>{{ selected.length }} selected</h3>
        <span class="space" />
        <button type="button" :disabled="!selected.length" @click="clearSelection">Clear</button>
      </div>
      <p v-if="!firstChannel" role="status">Add a channel in Server design before editing channels.</p>
      <div ref="list" class="bulk-list scroll">
        <section v-for="c in categories" :key="c.id" role="group" :aria-label="categoryLabel(c)">
          <h4 v-if="c.channels.length">{{ categoryLabel(c) }}</h4>
          <label v-for="ch in c.channels" :key="ch.id" class="line">
            <input :autofocus="ch === firstChannel" type="checkbox" v-model="selected" :value="ch.id" />
            <component :is="kinds[ch.type]" />{{ displayName(ch.name) }}
            <small v-if="ambiguous(c.channels, ch)">{{ ch.id }}</small>
          </label>
        </section>
      </div>
    </div>
    <div class="bulk-settings">
      <label>Move to category
        <select v-model="destination">
          <option value="">Keep current categories</option>
          <option v-for="c in categories" :key="c.id" :value="c.id">{{ categoryLabel(c) }}</option>
        </select>
      </label>
      <p v-if="destination">Moved channels go to the end and inherit the destination’s access preset.</p>
      <label>Slowmode in seconds (0–21600)
        <input v-model="seconds" :aria-invalid="invalidSeconds" :aria-description="invalidSeconds ? preview.message : undefined" inputmode="numeric" placeholder="Keep current values" />
      </label>
      <label>Age restriction
        <select v-model="age">
          <option value="">Keep current values</option>
          <option value="on">On</option>
          <option value="off">Off</option>
        </select>
      </label>
      <h3 aria-live="polite">Preview · {{ preview.rows?.length ?? 0 }} changed</h3>
      <p v-if="preview.message" role="status">{{ preview.message }}</p>
      <div v-else class="bulk-review scroll" tabindex="0">
        <section v-for="row in preview.rows" :key="row.id">
          <strong>{{ row.name }}</strong> <small>{{ row.id }}</small>
          <p v-for="line in row.lines" :key="line">{{ line }}</p>
        </section>
      </div>
    </div>
  </div>
  <div class="line">
    <small>Undo in one step</small>
    <span class="space" />
    <button type="button" @click="emit('cancel')">Cancel</button>
    <button type="button" class="primary" :disabled="!preview.config" @click="preview.config && emit('apply', preview.config)">Apply changes</button>
  </div>
</template>
