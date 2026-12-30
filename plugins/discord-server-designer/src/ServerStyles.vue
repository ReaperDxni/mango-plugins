<script setup lang="ts">
import { useLocale } from './locale'
import { computed, ref } from 'vue'
import { Check, ChevronDown, Download, Upload, Trash2, Bookmark, RefreshCw, Paintbrush } from '@lucide/vue'
import { kinds, scopes, accessNames } from './icons'
import { labels } from './resourceLabels'
import { cases, formatName } from './channelDesign'
import {
  checkedStyle,
  parseStyle,
  reviewStyle,
  serverStyles,
  styleFileLimit,
  styleLimit,
  type ServerStyle,
} from './serverStyles'
import { useStyleLibrary } from './useStyleLibrary'
import { downloadJson } from './download'
import type { Config } from './model'
import type { DocumentStore } from './projects'
const tr = useLocale()
const props = defineProps<{ config: Config; initial: string; store?: DocumentStore }>()
const emit = defineEmits<{ apply: [value: Config] }>()
const all = props.config.categories.map((c) => c.id)
const categoryLabels = labels(props.config.categories)
const ids = ref(props.initial ? [props.initial] : all)
const categories = ref(true)
const channels = ref(!props.initial)
const replace = ref(true)
const previous = ref('')
const before = ref(false)
const library = ref(false)
const { saved, busy, ready, error, reload, write } = useStyleLibrary(props.store)
const draft = ref({ ...serverStyles[0]! })
const notice = ref('')
const fileError = ref('')
const importing = ref(false)
const file = ref<HTMLInputElement>()
const removing = ref('')
const examples = serverStyles.map((style) => ({
  style,
  header: formatName('Gaming', 'text', {
    style: 'Custom',
    pattern: style.categoryPattern,
    letterCase: style.categoryCase,
  }),
  channel: formatName('clips', 'text', {
    style: 'Custom',
    pattern: style.channelPattern,
    letterCase: style.channelCase,
  }),
}))
function chosen(item: ServerStyle) {
  return (
    item.categoryPattern === draft.value.categoryPattern &&
    item.categoryCase === draft.value.categoryCase &&
    item.channelPattern === draft.value.channelPattern &&
    item.channelCase === draft.value.channelCase
  )
}
function pick(item: ServerStyle) {
  draft.value = { ...item }
  removing.value = ''
  before.value = false
  notice.value = fileError.value = ''
  if (ready.value) error.value = ''
}
const result = computed(() => {
  try {
    return {
      review: reviewStyle(
        props.config,
        { ...draft.value, name: 'Preview' },
        {
          ids: ids.value,
          categories: categories.value,
          channels: channels.value,
          replace: replace.value,
          previous: saved.value.find((item) => item.name === previous.value),
        },
      ),
    }
  } catch (e) {
    return { error: (e as Error).message }
  }
})
const preview = computed(() => (before.value ? props.config : (result.value.review?.next ?? props.config)))
const summary = computed(() => {
  const item = result.value.review
  if (!all.length) return 'Add a category to apply a style.'
  if (!ids.value.length) return 'Select a category in the preview.'
  if (!categories.value && !channels.value) return 'Choose which names to format.'
  if (!item) return 'Check the patterns.'
  if (!(item.categories + item.channels)) return 'No names would change.'
  return (
    item.categories +
    ' ' +
    tr(item.categories === 1 ? 'category' : 'categories') +
    ' · ' +
    item.channels +
    ' ' +
    tr(item.channels === 1 ? 'channel' : 'channels')
  )
})
const style = computed(() => {
  try {
    return { data: checkedStyle(draft.value) }
  } catch (e) {
    return { error: (e as Error).message }
  }
})
async function save() {
  const item = style.value.data
  if (!item) return
  notice.value = fileError.value = removing.value = ''
  if (await write([...saved.value, item]))
    notice.value = tr('Saved “{name}” for all projects.').replace('{name}', () => item.name)
}
async function remove(name: string) {
  notice.value = fileError.value = ''
  if (removing.value !== name) {
    removing.value = name
    return
  }
  removing.value = ''
  if (previous.value === name) previous.value = ''
  if (await write(saved.value.filter((s) => s.name !== name)))
    notice.value = tr('Removed “{name}” from the library.').replace('{name}', () => name)
}
function download() {
  if (style.value.data) downloadJson('discord-style.json', JSON.stringify(style.value.data, null, 2) + '\n')
}
async function readFile(event: Event) {
  const target = event.target as HTMLInputElement
  const value = target.files?.[0]
  target.value = ''
  if (!value || importing.value) return
  importing.value = true
  notice.value = fileError.value = removing.value = ''
  try {
    if (value.size > styleFileLimit) throw Error('Style files must fit within 8 KiB.')
    const source = new TextDecoder('utf-8', { fatal: true }).decode(await value.arrayBuffer())
    pick(parseStyle(source))
    notice.value = 'Imported into preview. Save to keep this style.'
  } catch (e) {
    fileError.value = e instanceof TypeError ? 'Choose a UTF-8 JSON style file.' : (e as Error).message
  } finally {
    importing.value = false
  }
}
function apply() {
  const review = result.value.review
  if (review && (review.categories || review.channels)) emit('apply', review.next)
}
</script>
<template>
  <div class="server-styles">
    <div class="style-controls scroll">
      <div class="line style-switch">
        <button type="button" :aria-pressed="!library" @click="library = false">
          <Paintbrush />{{ tr('Presets') }}
        </button>
        <button type="button" :aria-pressed="library" @click="library = true">
          <Bookmark />{{ tr('My styles ·') }} {{ saved.length }}
        </button>
      </div>
      <div v-if="!library" class="style-cards">
        <button
          v-for="({ style: option, header, channel }, i) in examples"
          :key="option.name"
          type="button"
          :aria-label="option.name + ' style'"
          :aria-pressed="chosen(option)"
          :class="'palette-' + i"
          :disabled="importing"
          @click="pick(option)"
        >
          <small class="line">{{ option.name }}<Check v-if="chosen(option)" /></small>
          <b>{{ header }}</b
          ><span># {{ channel }}</span>
        </button>
        <button class="style-library-link" type="button" @click="library = true">
          <Bookmark />{{ tr('Save or import') }}
        </button>
      </div>
      <div v-else class="style-files">
        <p>
          {{
            tr(
              'Save both patterns for all your projects. A style file contains only its name and formatting.',
            )
          }}
        </p>
        <div class="style-saved scroll" v-if="saved.length">
          <div class="line" v-for="item in saved" :key="item.name">
            <button
              type="button"
              :disabled="busy || importing"
              :title="item.name"
              :aria-label="'Use ' + item.name"
              @click="pick(item)"
            >
              <span>{{ item.name }}</span
              ><Check v-if="chosen(item)" />
            </button>
            <button v-if="removing === item.name" type="button" @click="removing = ''">
              {{ tr('Cancel') }}
            </button>
            <button
              type="button"
              class="danger"
              :disabled="busy || !ready"
              :aria-label="(removing === item.name ? 'Confirm removal of ' : 'Remove ') + item.name"
              @click="remove(item.name)"
            >
              <template v-if="removing === item.name">{{ tr('Remove?') }}</template
              ><Trash2 v-else />
            </button>
          </div>
        </div>
        <label
          >{{ tr('Style name') }}<input maxlength="48" v-model="draft.name" :disabled="importing"
        /></label>
        <div class="line">
          <button
            type="button"
            v-if="store"
            class="outline"
            @click="save"
            :disabled="busy || importing || !ready || !style.data || saved.length >= styleLimit"
          >
            <Bookmark />{{ tr('Save style') }}
          </button>
          <button type="button" :disabled="importing || busy" @click="file?.click()">
            <Upload />{{ tr('Import style') }}
          </button>
          <input
            ref="file"
            :aria-label="tr('Style file')"
            type="file"
            accept=".json,application/json"
            hidden
            @change="readFile"
          />
          <button type="button" :disabled="importing || !style.data" @click="download">
            <Download />{{ tr('Export style') }}
          </button>
        </div>
        <small v-if="saved.length >= styleLimit">{{
          tr('Library full. Remove one of the 32 saved styles to add another.')
        }}</small>
        <p role="status" v-if="notice">{{ tr(notice) }}</p>
        <p role="alert" class="warn" v-if="fileError || error || style.error">
          {{ tr(fileError || error || style.error || '') }}
        </p>
        <button v-if="error && !ready" type="button" :disabled="busy" @click="reload">
          <RefreshCw />{{ tr('Reload library') }}
        </button>
      </div>
      <div class="style-patterns">
        <label class="line"><input type="checkbox" v-model="categories" />{{ tr('Category names') }}</label>
        <input
          :aria-label="tr('Category pattern')"
          maxlength="100"
          :disabled="importing"
          v-model="draft.categoryPattern"
        />
        <select :aria-label="tr('Category letter case')" :disabled="importing" v-model="draft.categoryCase">
          <option v-for="c in cases" :key="c" :value="c">{{ tr(c) }}</option>
        </select>
        <label class="line"><input type="checkbox" v-model="channels" />{{ tr('Channel names') }}</label>
        <input
          :aria-label="tr('Channel pattern')"
          maxlength="100"
          :disabled="importing"
          v-model="draft.channelPattern"
        />
        <select :aria-label="tr('Channel letter case')" :disabled="importing" v-model="draft.channelCase">
          <option v-for="c in cases" :key="c" :value="c">{{ tr(c) }}</option>
        </select>
      </div>
      <small>{{
        tr(
          'Use {name} once. Add {icon} for emoji or {n} for position. Channel numbers restart in each category.',
        )
      }}</small>
      <label class="line"
        ><input type="checkbox" v-model="replace" />{{
          tr('Replace built-in decorations and the current pattern')
        }}</label
      >
      <label v-if="replace && saved.length"
        >{{ tr('Previous custom style') }}
        <select v-model="previous">
          <option value="">{{ tr('None') }}</option>
          <option v-for="item in saved" :key="item.name" :value="item.name">{{ item.name }}</option>
        </select>
      </label>
    </div>
    <div class="style-preview">
      <div class="line">
        <h3>{{ tr('Preview') }}</h3>
        <span class="space" />
        <div class="line style-switch">
          <button type="button" :aria-pressed="before" @click="before = true">{{ tr('Before') }}</button>
          <button type="button" :aria-pressed="!before" @click="before = false">{{ tr('After') }}</button>
        </div>
      </div>
      <div v-if="all.length" class="line style-scope">
        <small>{{ ids.length }} {{ tr('of') }} {{ all.length }} {{ tr('categories') }}</small
        ><span class="space" /> <button type="button" @click="ids = all">{{ tr('All') }}</button
        ><button type="button" @click="ids = []">{{ tr('None') }}</button>
      </div>
      <div class="style-tree scroll" role="region" :aria-label="tr('Server style preview')">
        <p v-if="!all.length">{{ tr('Create a category or choose a setup to preview your server.') }}</p>
        <section
          v-for="(cat, i) in preview.categories"
          :key="cat.id"
          :class="{ excluded: !ids.includes(cat.id) }"
        >
          <label class="line"
            ><input
              type="checkbox"
              :value="cat.id"
              :aria-label="tr('Include ') + categoryLabels[i]?.label"
              v-model="ids"
            />
            <ChevronDown /><strong>{{ cat.name }}</strong
            ><span class="space" /><component
              :is="scopes[cat.access]"
              :aria-label="accessNames[cat.access]"
            />
          </label>
          <div v-for="ch in cat.channels" :key="ch.id" class="line">
            <component :is="kinds[ch.type]" />{{ ch.name }}
          </div>
        </section>
      </div>
      <p v-if="result.error" role="alert" class="warn">{{ tr(result.error) }}</p>
      <p v-if="result.review?.collisions" role="alert" class="warn">
        {{ tr('Some names would be duplicates. Check the preview or add {n}.') }}
      </p>
    </div>
  </div>
  <div class="line style-apply">
    <div>
      <b role="status">{{ tr(summary) }}</b>
      <p>{{ tr('One undo restores all previous names.') }}</p>
    </div>
    <span class="space" />
    <button
      class="primary"
      type="button"
      :disabled="busy || importing || !(result.review?.categories || result.review?.channels)"
      @click="apply"
    >
      <Check />{{ tr('Apply style') }}
    </button>
  </div>
</template>
