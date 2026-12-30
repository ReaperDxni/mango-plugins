<script setup lang="ts">
import { useLocale } from './locale'
import { computed, ref, watch } from 'vue'

import type { DocumentStore } from './projects'
import { useStyleLibrary } from './useStyleLibrary'
import { cases, styles, formatName, iconFor, type Format } from './channelDesign'
import { kinds } from './icons'
import type { Kind } from './model'
const tr = useLocale()
const props = defineProps<{
  store?: DocumentStore
  modelValue: Format
  name: string
  kind: Kind
  index?: number
}>()
const { saved } = useStyleLibrary(props.store)
const format = ref({ ...props.modelValue })
const emit = defineEmits<{ 'update:modelValue': [value: Format] }>()
watch(format, (value) => emit('update:modelValue', { ...value }), { deep: true, flush: 'sync' })
const sample = computed(() => props.name.trim() || 'general')
function useSaved(event: Event) {
  const select = event.target as HTMLSelectElement
  const item = saved.value[Number(select.value)]
  if (item) format.value = { style: 'Custom', pattern: item.channelPattern, letterCase: item.channelCase }
  select.value = ''
}
function preview(style: Format['style']) {
  try {
    return formatName(sample.value, props.kind, { ...format.value, style }, props.index)
  } catch {
    return 'Check format'
  }
}
const result = computed(() => {
  try {
    return { name: formatName(sample.value, props.kind, format.value, props.index) }
  } catch (e) {
    return { error: (e as Error).message }
  }
})
</script>
<template>
  <div class="name-designer">
    <div class="name-result" aria-live="polite">
      <small>{{ tr('Channel preview') }}</small>
      <b class="line" v-if="result.name"><component :is="kinds[kind]" />{{ result.name }}</b>
      <p v-else class="warn">{{ tr(result.error ?? '') }}</p>
    </div>
    <label
      >{{ tr('Channel style') }}
      <select v-model="format.style">
        <option v-for="s in styles" :key="s" :value="s">{{ s }} · {{ preview(s) }}</option>
        <option value="Custom">{{ tr('Custom') }}</option>
      </select>
    </label>
    <label v-if="saved.length"
      >{{ tr('Saved format') }}
      <select @change="useSaved">
        <option value="" disabled selected>{{ tr('Choose from My styles') }}</option>
        <option v-for="(s, i) in saved" :key="s.name" :value="i">
          {{ s.name }} · {{ s.channelPattern }}
        </option>
      </select>
    </label>
    <div class="style-tiles">
      <button
        type="button"
        v-for="s in styles"
        :key="s"
        :title="preview(s)"
        :aria-pressed="format.style === s"
        @click="format.style = s"
      >
        <small>{{ s }}</small
        ><span>{{ preview(s) }}</span>
      </button>
      <button type="button" :aria-pressed="format.style === 'Custom'" @click="format.style = 'Custom'">
        <small>{{ tr('Custom') }}</small
        ><span>{{ tr('+ Your format') }}</span>
      </button>
    </div>
    <template v-if="format.style === 'Custom'">
      <label
        >{{ tr('Name pattern') }}<input maxlength="100" v-model="format.pattern" placeholder="{icon}・{name}"
      /></label>
      <p>{{ tr('Include {name}. Use {icon} for an automatic emoji or {n} for numbering.') }}</p>
    </template>
    <div class="studio-pair">
      <label
        >{{ tr('Letter case')
        }}<select v-model="format.letterCase">
          <option v-for="s in cases" :key="s" :value="s">{{ tr(s) }}</option>
        </select></label
      >
      <label
        >{{ tr('Icon override')
        }}<input
          maxlength="20"
          v-model="format.icon"
          :placeholder="iconFor(sample, kind) + tr(' Automatic')"
          @input="
            !['Emoji', 'Framed', 'Orbit', 'Studio', 'Broadcast', 'Custom'].includes(format.style) &&
            (format.style = 'Emoji')
          "
      /></label>
    </div>
  </div>
</template>
