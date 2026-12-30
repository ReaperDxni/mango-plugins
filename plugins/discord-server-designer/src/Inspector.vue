<script setup lang="ts">
import { useLocale } from './locale'
import { labels as resourceLabels } from './resourceLabels'
import { computed } from 'vue'
import {
  SlidersHorizontal,
  X,
  Copy,
  Trash2,
  Folder,
  Shield,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  Link2,
  Clock3,
} from '@lucide/vue'
import { audio, types, access, type Channel, type Config, type Kind } from './model.ts'
import { labels, kinds, scopes, accessNames } from './icons'
import { find, move } from './structure.ts'
const tr = useLocale()
const props = defineProps<{
  config: Config
  id: string
  project: string
  update: (edit: (draft: Config) => void, name?: string) => boolean
}>()
const emit = defineEmits(['category-style','design','studio','close', 'duplicate', 'delete', 'select', 'type'])
const selected = computed(() => find(props.config, props.id))
const cat = computed(() => selected.value.category)
const categoryOptions = computed(() => resourceLabels(props.config.categories))
const ch = computed(() => selected.value.channel)
const list = computed(() => (ch.value ? cat.value!.channels : cat.value ? props.config.categories : props.config.roles))
const position = computed(() => list.value.findIndex((r) => r.id === props.id))
const seconds = computed(() =>
  [...new Set([0, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 21600, ch.value?.slowmode ?? 0])].sort(
    (a, b) => a - b,
  ),
)
function value(e: Event) {
  return (e.target as HTMLInputElement).value
}
function edit(fn: (s: ReturnType<typeof find>) => void) {
  props.update((d) => fn(find(d, props.id)))
}
function relocate(index: number, parent = cat.value?.id ?? '') {
  props.update((d) => move(d, props.id, parent, index))
}
function setting(key: keyof Channel, input: string | number | boolean) {
  edit((s) => {
    if (input) Object.assign(s.channel!, { [key]: input })
    else delete s.channel![key]
  })
}
function changeType(e: Event) {
  const type = value(e) as Kind
  ;(e.target as HTMLSelectElement).value = ch.value!.type
  emit('type', type)
}
</script>
<template>
  <aside class="inspector">
    <div class="line panel-title">
      <SlidersHorizontal /> {{ tr('Inspector') }} <span class="space" />
      <button :title="tr('Close inspector')" @click="emit('close')"><X /></button>
    </div>
    <div class="fields scroll">
      <template v-if="selected.item">
        <h3>
          <component :is="ch ? kinds[ch.type] : cat ? Folder : Shield" />
          {{ tr(ch ? 'Channel settings' : cat ? 'Category settings' : 'Role settings') }}
        </h3>
        <label
          >{{ tr(ch ? 'Channel name' : cat ? 'Category name' : 'Role name') }}
          <input
            :value="selected.item.name"
            maxlength="100"
            @change="(e) => edit((s) => (s.item!.name = value(e).trim()))"
            @keydown.enter="($event.target as HTMLInputElement).blur()"
          />
        </label>
        <template v-if="ch && cat">
          <button class="outline design-trigger" @click="emit('design')">{{ tr('✦ Format channel name') }}</button>
          <label
            >{{ tr('Channel type') }}
            <span class="select"
              ><component :is="kinds[ch.type]" />
              <select :value="ch.type" @change="changeType">
                <option v-for="kind in types" :key="kind" :value="kind">{{ tr(labels[kind]) }}</option></select
              ><ChevronDown />
            </span>
          </label>
          <label
            >{{ tr('Category') }}
            <span class="select"
              ><Folder />
              <select :value="cat.id" @change="relocate(500, value($event))">
                <option v-for="c in categoryOptions" :key="c.id" :value="c.id">{{ c.label }}</option></select
              ><ChevronDown />
            </span>
          </label>
          <label v-if="!audio(ch.type)">
            <span class="line"
              >{{ tr('Topic') }}<span class="space" /><small
                >{{ ch.topic?.length ?? 0 }}/{{ ch.type === 'forum' ? 4096 : 1024 }}</small
              ></span
            >
            <textarea
              rows="3"
              :placeholder="tr('Add a channel topic')"
              :maxlength="ch.type === 'forum' ? 4096 : 1024"
              :value="ch.topic"
              @change="setting('topic', value($event))"
            />
          </label>
          <label v-else
            >{{ tr('User limit (0 for unlimited)') }}
            <input
              type="number"
              min="0"
              :max="ch.type === 'stage' ? 10000 : 99"
              :value="ch.userLimit ?? 0"
              @change="edit((s) => (s.channel!.userLimit = Number(value($event))))"
            />
          </label>
          <label
            >{{ tr('Slowmode') }}
            <span class="select"
              ><Clock3 />
              <select :value="ch.slowmode ?? 0" @change="setting('slowmode', Number(value($event)))">
                <option v-for="n in seconds" :key="n" :value="n">
                  {{ !n ? tr('Off') : n % 3600 === 0 ? n / 3600 + ' h' : n % 60 === 0 ? n / 60 + ' min' : n + ' s' }}
                </option></select
              ><ChevronDown />
            </span>
          </label>
          <label class="line"
            >{{ tr('Age-restricted channel') }}<span class="space" /><input
              type="checkbox"
              class="switch"
              :checked="ch.nsfw"
              @change="setting('nsfw', !ch.nsfw)"
          /></label>
          <div class="divider" />
          <h3><Shield />{{ tr('Permissions') }}</h3>
          <button class="inherit" :title="tr('Edit category access')" @click="emit('select', cat.id)">
            <Link2 />{{ tr('Synced with category') }}<span class="space" /><component :is="scopes[cat.access]" />
          </button>
        </template>
        <template v-else-if="cat">
          <button class="outline design-trigger" @click="emit('category-style')">{{ tr('✦ Format category name') }}</button>
          <label
            >{{ tr('Access preset') }}
            <span class="select"
              ><component :is="scopes[cat.access]" />
              <select
                :value="cat.access"
                @change="(e) => edit((s) => (s.category!.access = value(e) as typeof cat.access))"
              >
                <option v-for="preset in access" :key="preset" :value="preset">
                  {{ tr(accessNames[preset]) }}
                </option></select
              ><ChevronDown />
            </span>
          </label>
          <p>
            {{
              tr(cat.access === 'private'
                ? 'Only selected roles should see these channels.'
                : cat.access === 'announcements'
                  ? 'Everyone can read. Selected roles can post.'
                  : 'Open to everyone. Role selections are inactive.')
            }}
          </p>
          <h3><Shield />{{ tr('Assigned roles') }}</h3>
          <p v-if="!config.roles.length">{{ tr('Create roles in the Roles tab.') }}</p>
          <label v-for="r in config.roles" :key="r.id" class="line">
            <input
              type="checkbox"
              :checked="cat.roles.includes(r.id)"
              @change="
                edit((s) => {
                  const c = s.category!
                  c.roles = c.roles.includes(r.id) ? c.roles.filter((id) => id !== r.id) : [...c.roles, r.id]
                })
              "
            />{{ r.name }}
          </label>
        </template>
        <button v-else class="outline" @click="emit('studio')">{{ tr('Role color & display') }}</button>
        <p v-if="selected.role">{{ tr('Referenced by') }} {{ config.categories.filter((c) => c.roles.includes(id)).length }} {{ tr('category presets.') }}</p>
        <div class="divider" />
        <div class="line">
          Position {{ position + 1 }} {{ tr('of') }} {{ list.length }}<span class="space" />
          <button :title="tr('Move up')" :disabled="position < 1" @click="relocate(position - 1)"><ArrowUp /></button>
          <button :title="tr('Move down')" :disabled="position === list.length - 1" @click="relocate(position + 1)">
            <ArrowDown />
          </button>
        </div>
        <div class="line">
          <button class="outline" @click="emit('duplicate')"><Copy />{{ tr('Duplicate') }}</button>
          <button class="danger" @click="emit('delete')"><Trash2 />{{ tr('Delete') }}</button>
        </div>
      </template>
      <template v-else>
        <h3>{{ tr('Server settings') }}</h3>
        <button class="outline" @click="emit('studio')">{{ tr('Icon, banner & messages') }}</button>
        <label
          >{{ tr('Project name') }}<input
            :value="project"
            maxlength="100"
            @change="
              (e) =>
                value(e).trim() ? update(() => {}, value(e).trim()) : ((e.target as HTMLInputElement).value = project)
            "
        /></label>
        <label
          >{{ tr('Server name') }}<input
            :value="config.server.name"
            maxlength="100"
            @change="(e) => update((d) => (d.server.name = value(e).trim()))"
        /></label>
        <label
          >{{ tr('Description') }}<textarea
            :value="config.server.description"
            rows="5"
            maxlength="1000"
            @change="(e) => update((d) => (d.server.description = value(e)))"
          />
        </label>
        <p>{{ tr('Project names stay on this device. Server details are included in version 1 JSON.') }}</p>
      </template>
    </div>
  </aside>
</template>
