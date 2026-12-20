<script setup lang="ts">
import { computed } from 'vue'
import { ChevronDown, Layers, Shield } from '@lucide/vue'
import { kinds, accessNames } from './icons'
import { setup, styles, templates, channelName, type Template, type NameStyle } from './setups'

const props = defineProps<{ apply: boolean; template: Template; naming: NameStyle }>()
const emit = defineEmits<{ 'update:template': [Template]; 'update:naming': [NameStyle] }>()
const selected = computed({
  get: () => props.template,
  set: (value: Template) => emit('update:template', value),
})
const preview = computed(() => setup('Preview', props.template, props.naming))
const count = computed(() => preview.value.categories.reduce((n, c) => n + c.channels.length, 0))
</script>
<template>
  <div class="setup-picker">
    <div class="setup-options">
      <label>Starter template
        <select v-model="selected" :autofocus="apply">
          <option v-for="item in templates" :key="item" :disabled="apply && item === 'Empty'">{{ item }}</option>
        </select>
      </label>
      <template v-if="template !== 'Empty'">
        <h3>Channel style</h3>
        <button v-for="item in styles" :key="item" type="button" :aria-pressed="naming === item" @click="emit('update:naming', item)">
          {{ item }}<span class="space" /> <span>{{ channelName('general', 'text', item) }}</span>
        </button>
      </template>
      <p v-else>Start without roles or channels. You can apply a setup later.</p>
    </div>
    <div class="setup-preview scroll" tabindex="0" aria-label="Setup preview">
      <div v-if="template === 'Empty'" class="blank-setup"><Layers />Empty server</div>
      <template v-else>
        <p aria-live="polite">{{ preview.categories.length }} categories · {{ count }} channels</p>
        <div v-for="category in preview.categories" :key="category.id">
          <div class="line"><ChevronDown /><b>{{ category.name }}</b><span class="space" /><small>{{ accessNames[category.access] }}</small></div>
          <div class="line preview-channel" v-for="channel in category.channels" :key="channel.id">
            <component :is="kinds[channel.type]" />{{ channel.name }}
          </div>
        </div>
        <p v-if="preview.roles.length" class="line"><Shield />{{ preview.roles.map(r => r.name).join(' · ') }}</p>
      </template>
    </div>
  </div>
</template>
