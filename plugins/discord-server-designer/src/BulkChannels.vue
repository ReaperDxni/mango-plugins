<script setup lang="ts">
import { useLocale } from './locale'
import { computed, ref } from 'vue'
import { labels } from './resourceLabels'
import { previewChannelChanges } from './bulkChannels'
import { accessNames, kinds } from './icons'
import { type Category, type Config, InputError } from './model'
import type { DocumentStore } from './projects'
import NameDesigner from './NameDesigner.vue'
import {baseName, type Format} from './channelDesign'
import { find } from './structure'

const tr = useLocale()
const props = defineProps<{ styleStore?: DocumentStore; config: Config; designing?:boolean; initial?:string }>()
const emit = defineEmits<{ apply: [config: Config]; cancel: [] }>()
const selected = ref<string[]>(props.designing && props.initial ? [props.initial] : [])
const design = ref<Format>({style:'Emoji',letterCase:'Original',pattern:'{icon}・{name}'})
const strip = ref(true)
const sample = computed(()=>props.config.categories.flatMap(c=>c.channels).find(c=>selected.value.includes(c.id)) ?? firstChannel.value)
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
      naming: props.designing ? {...design.value,strip:strip.value} : undefined,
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
      if (from.name !== to.name) lines.push('→ ' + to.name)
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
        <h3>{{ selected.length }} {{ tr('selected') }}</h3>
        <span class="space" />
        <button type="button" @click="selected=categories.flatMap(c=>c.channels.map(ch=>ch.id))">{{ tr('Select all') }}</button>
        <button type="button" :disabled="!selected.length" @click="clearSelection">{{ tr('Clear') }}</button>
      </div>
      <p v-if="!firstChannel" role="status">{{ tr('Add a channel in Server design before editing channels.') }}</p>
      <div ref="list" class="bulk-list scroll">
        <section v-for="c in categories" :key="c.id" role="group" :aria-label="categoryLabel(c)">
          <h4 class="line" v-if="c.channels.length">{{ categoryLabel(c) }}
            <button type="button" v-if="designing" @click="selected=c.channels.map(ch=>ch.id)">{{ tr('Only this group') }}</button></h4>
          <label v-for="ch in c.channels" :key="ch.id" class="line">
            <input :autofocus="ch === firstChannel" type="checkbox" v-model="selected" :value="ch.id" />
            <component :is="kinds[ch.type]" />{{ displayName(ch.name) }}
            <small v-if="ambiguous(c.channels, ch)">{{ ch.id }}</small>
          </label>
        </section>
      </div>
    </div>
    <div class="bulk-settings">
      <template v-if="designing">
        <NameDesigner :store="styleStore" v-if="sample" :name="strip?baseName(sample.name,design):sample.name" :kind="sample.type" v-model="design" />
        <label class="line"><input type="checkbox" v-model="strip"/>{{ tr('Replace existing Designer decorations') }}</label>
      </template>
      <template v-else>
      <label>{{ tr('Move to category') }}
        <select v-model="destination">
          <option value="">{{ tr('Keep current categories') }}</option>
          <option v-for="c in categories" :key="c.id" :value="c.id">{{ categoryLabel(c) }}</option>
        </select>
      </label>
      <p v-if="destination">{{ tr('Moved channels go to the end and inherit the destination’s access preset.') }}</p>
      <label>{{ tr('Slowmode in seconds (0–21600)') }}
        <input v-model="seconds" :aria-invalid="invalidSeconds" :aria-description="invalidSeconds ? preview.message : undefined" inputmode="numeric" :placeholder="tr('Keep current values')" />
      </label>
      <label>{{ tr('Age restriction') }}
        <select v-model="age">
          <option value="">{{ tr('Keep current values') }}</option>
          <option value="on">{{ tr('On') }}</option>
          <option value="off">{{ tr('Off') }}</option>
        </select>
      </label>
      </template>
      <h3 aria-live="polite">{{ tr('Preview ·') }} {{ preview.rows?.length ?? 0 }} {{ tr('changed') }}</h3>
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
    <small>{{ tr('Undo in one step') }}</small>
    <span class="space" />
    <button type="button" @click="emit('cancel')">{{ tr('Cancel') }}</button>
    <button type="button" class="primary" :disabled="!preview.config" @click="preview.config && emit('apply', preview.config)">{{ tr('Apply changes') }}</button>
  </div>
</template>
