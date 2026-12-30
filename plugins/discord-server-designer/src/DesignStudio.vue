<script setup lang="ts">
import { useLocale } from './locale'
import { computed, ref } from 'vue'
import { Download, Plus, Trash2 } from '@lucide/vue'
import { catalog, validateStudio, type Studio } from './studio'
import { bytes, type Config } from './model'
import { downloadJson } from './download'
import Banner from './Banner.vue'
const tr = useLocale()
const props = defineProps<{ config: Config; initial?: Studio; selected: string }>()
defineEmits<{ apply: [data: Studio] }>()
const config = props.config
const channels = config.categories
  .flatMap((c) => c.channels)
  .filter((c) => ['text', 'announcement'].includes(c.type))
const roleId = ref(config.roles.find((r) => r.id === props.selected)?.id ?? config.roles[0]?.id)
const data = ref<Studio>(structuredClone(props.initial ?? { roles: [], messages: [] }))
const tabs = ['Branding', 'Role display', 'Messages']
const tab = ref(config.roles.some((r) => r.id === props.selected) ? 'Role display' : 'Branding')
const role = computed(() => data.value.roles.find((r) => r.id === roleId.value))
function badge() {
  if (!role.value && roleId.value)
    data.value.roles.push({ id: roleId.value, color: '#93b5ff', hoist: false, mentionable: false })
}
const index = ref(0)
const current = computed(() => data.value.messages[index.value])
function removeMessage() {
  data.value.messages.splice(index.value, 1)
  index.value = 0
}
function add() {
  data.value.messages.push({
    id: crypto.randomUUID(),
    channelId: channels.find((c) => c.id === props.selected)?.id ?? channels[0]?.id ?? '',
    content: 'Welcome to {server}, {member}!',
    title: 'Start here',
    description: 'Introduce yourself and check the rules.',
    color: '#8e9bff',
    footer: '',
    fields: [],
  })
  index.value = data.value.messages.length - 1
}
const preview = computed<Partial<ReturnType<typeof catalog>> & { error?: string }>(() => {
  if (!data.value.messages.length) return {}
  try {
    return catalog(config, data.value)
  } catch (e) {
    return { error: (e as Error).message }
  }
})
const rendered = computed(() => preview.value.previews?.[index.value]?.payload)
const busy = ref(false)
const warning = ref('')
async function artwork(event: Event, key: 'banner' | 'icon') {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || busy.value) return
  warning.value = ''
  busy.value = true
  let image: ImageBitmap | undefined
  try {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5000000) throw Error()
    image = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    canvas.width = key === 'icon' ? 112 : 540
    canvas.height = key === 'icon' ? 112 : 216
    const scale = Math.max(canvas.width / image.width, canvas.height / image.height)
    const w = scale * image.width,
      h = scale * image.height
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h)
    const value = canvas.toDataURL('image/webp', 0.78)
    validateStudio({ ...data.value, [key]: value })
    data.value[key] = value
  } catch {
    warning.value = 'Choose a PNG, JPEG or WebP under 5 MB. Smaller images leave more room for messages.'
  } finally {
    image?.close()
    busy.value = false
  }
}
const size = computed(() => Math.ceil(bytes(JSON.stringify(data.value)) / 1000))
function download() {
  if (preview.value.value) downloadJson('messages.json', JSON.stringify(preview.value.value, null, 2) + '\n')
}
</script>
<template>
  <div class="idea-chips">
    <button type="button" v-for="name in tabs" :key="name" :aria-pressed="tab === name" @click="tab = name">
      {{ tr(name) }}
    </button>
  </div>
  <div class="studio-layout">
    <div class="studio-stack">
      <template v-if="tab === 'Branding'">
        <h3>{{ tr('Server artwork') }}</h3>
        <template v-for="key in ['icon', 'banner'] as const" :key="key">
          <label
            >{{ tr(key === 'icon' ? 'Server icon' : 'Server banner')
            }}<input
              type="file"
              accept="image/png,image/webp,image/jpeg"
              :disabled="busy"
              @change="artwork($event, key)"
          /></label>
          <button v-if="data[key]" type="button" @click="delete data[key]">{{ tr('Remove') }} {{ key }}</button>
        </template>
        <p>{{ tr('PNG, JPEG or WebP · 5 MB each. Artwork is center-cropped and compressed on this device.') }}</p>
      </template>
      <template v-if="tab === 'Role display'">
        <label
          >{{ tr('Role') }}<select v-model="roleId">
            <option v-for="r in config.roles" :key="r.id" :value="r.id">{{ r.name }}</option>
          </select></label
        >
        <template v-if="role">
          <label>{{ tr('Role color') }}<input type="color" v-model="role.color" /></label>
          <label class="line"><input type="checkbox" v-model="role.hoist" />{{ tr('Separate group in member list') }}</label>
          <label class="line"><input type="checkbox" v-model="role.mentionable" />{{ tr('Mark as mentionable') }}</label>
          <button type="button" @click="data.roles = data.roles.filter((r) => r.id !== roleId)">
            {{ tr('Reset display') }}
          </button>
        </template>
        <button v-else-if="roleId" type="button" class="outline" @click="badge">{{ tr('Customize role') }}</button>
        <p v-else>{{ tr('Create a role first.') }}</p>
        <p>{{ tr('These are display settings for the preview. They grant no permissions.') }}</p>
      </template>
      <template v-else>
        <div class="line">
          <button
            type="button"
            class="outline"
            :disabled="!channels.length || data.messages.length >= 100"
            @click="add"
          >
            <Plus />{{ tr('New message') }}
          </button>
          <button
            v-if="current"
            type="button"
            class="danger"
            @click="removeMessage"
          >
            <Trash2 />{{ tr('Remove') }}
          </button>
        </div>
        <p v-if="!channels.length">{{ tr('Add a text or announcement channel.') }}</p>
        <label v-if="data.messages.length"
          >{{ tr('Draft') }}<select v-model="index">
            <option v-for="(m, i) in data.messages" :key="m.id" :value="i">
              {{ i + 1 }} · {{ m.title || m.content.slice(0, 24) }}
            </option>
          </select></label
        >
        <template v-if="current">
          <label
            >{{ tr('Destination') }}<select v-model="current.channelId">
              <option v-for="c in channels" :key="c.id" :value="c.id">{{ c.name }}</option>
            </select></label
          >
          <label>{{ tr('Message') }}<textarea v-model="current.content" maxlength="2000" /></label>
          <p>{{ tr('Use {server}, {member} or {channel:ID}. Preview uses the sample member Alex.') }}</p>
          <label>{{ tr('Embed title') }}<input v-model="current.title" maxlength="256" /></label>
          <label>{{ tr('Description') }}<textarea v-model="current.description" maxlength="4096" /></label>
          <label>{{ tr('Accent color') }}<input type="color" v-model="current.color" /></label>
          <div class="line" v-for="(field, i) in current.fields" :key="i">
            <input :aria-label="tr('Field name')" v-model="field.name" maxlength="256" />
            <input :aria-label="tr('Field value')" v-model="field.value" maxlength="1024" />
            <button type="button" :aria-label="tr('Remove field')" @click="current.fields.splice(i, 1)">
              <Trash2 />
            </button>
          </div>
          <button
            type="button"
            class="outline"
            :disabled="current.fields.length === 25"
            @click="current.fields.push({ name: 'Details', value: 'Coming soon' })"
          >
            {{ tr('Add field') }}
          </button>
          <label>{{ tr('Footer') }}<input v-model="current.footer" maxlength="2048" /></label>
          <button type="button" :disabled="!preview.value" @click="download">
            <Download />{{ tr('Export messages.json') }}
          </button>
        </template>
      </template>
    </div>
    <div class="studio-sample">
      <img v-if="data.banner" :src="data.banner" class="studio-banner" :alt="tr('Server banner preview')" /><Banner
        v-else
      />
      <section>
        <img v-if="data.icon" class="studio-icon" :src="data.icon" :alt="tr('Server icon preview')" />
        <h3>{{ config.server.name }}</h3>
        <p>{{ config.server.description }}</p>
        <template v-if="tab === 'Messages' && current">
          <p># {{ channels.find((c) => c.id === current?.channelId)?.name || 'Missing channel' }}</p>
          <div v-if="rendered" class="studio-message">
            {{ rendered.content }}
            <div v-for="(card, i) in rendered.embeds" :key="i" :style="{ borderLeftColor: current.color }">
              <h3>{{ card.title }}</h3>
              {{ card.description }}
              <section v-for="(f, j) in card.fields" :key="j">
                <b>{{ f.name }}</b
                ><br />{{ f.value }}
              </section>
              <small>{{ card.footer?.text }}</small>
            </div>
          </div>
        </template>
        <template v-else>
          <small v-if="role?.hoist">{{ config.roles.find((r) => r.id === roleId)?.name }} · 1</small>
          <div class="line"><strong :style="{ color: role?.color }">Alex</strong><small>{{ tr('Today') }}</small></div>
          <div class="idea-chips">
            <span
              v-for="r in config.roles"
              :key="r.id"
              :style="{ color: data.roles.find((b) => b.id === r.id)?.color }"
              >{{ data.roles.find((b) => b.id === r.id)?.mentionable ? '@' : '● ' }}{{ r.name }}</span
            >
          </div>
        </template>
      </section>
    </div>
  </div>
  <p v-if="preview.error" class="warn">{{ preview.error }}</p>
  <p v-if="warning" role="alert">{{ warning }}</p>
  <p>{{ tr('Stored with this project on this device ·') }} {{ size }} {{ tr('/ 84 KB. Export messages separately for CC.') }}</p>
  <button type="button" class="primary" :disabled="busy || size > 84" @click="$emit('apply', data)">
    {{ tr('Save design locally') }}
  </button>
</template>
