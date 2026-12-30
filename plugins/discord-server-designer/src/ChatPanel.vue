<script setup lang="ts">
import { computed, ref } from 'vue'
import { Sparkles, Send, Check, MessagesSquare, Download } from '@lucide/vue'
import type { ChatPort } from './mangoChat'
import { InputError } from './model'
import type { Project } from './projects'
import { prepareDesign, type DesignAction, type Artwork } from './chatDesign'
import { illustrate } from './conceptArt'
import { useLocale } from './locale'
const tr = useLocale()
const props = defineProps<{ project: Project; port?: ChatPort }>()
const emit = defineEmits<{ apply: [result: ReturnType<typeof prepareDesign>]; close: [] }>()
const job = computed(() => props.port?.state.value)
const task = ref(job.value?.task ?? '')
const share = ref(false)
const auto = ref(false)
const sample = ref<DesignAction[]>()
const error = ref('')
const initial = Array.from(props.project.config.server.name)[0]?.toUpperCase()
const options = [
  { scene: 'summit', sky: '#142046', glow: '#c270cc', accent: '#ffcf8d', mark: initial },
  { scene: 'orbit', sky: '#070f32', glow: '#3462d6', accent: '#63f6eb', mark: initial },
  { scene: 'city', sky: '#190941', glow: '#e13094', accent: '#ffc756', mark: initial },
  { scene: 'waves', sky: '#042331', glow: '#2b9982', accent: '#ffeead', mark: initial },
] as const
const cards = options.map((item) => {
  const action: Artwork = { op: 'art', target: 'both', ...item }
  return { action, url: illustrate(action, 'banner') }
})
const stale = computed(() => !!job.value?.snapshot && job.value.snapshot !== JSON.stringify(props.project))
const preview = computed(() => {
  const actions = sample.value ?? job.value?.actions
  if (!actions || stale.value) return
  try {
    return { data: prepareDesign(props.project, actions, illustrate) }
  } catch (e) {
    return {
      error:
        e instanceof InputError ? e.message : 'Action failed. Check the names and fields in the request.',
    }
  }
})
function send() {
  const value = task.value.trim()
  if (!value || value.length > 2000 || !props.port) return
  try {
    props.port.send(value, share.value, auto.value)
    emit('close')
  } catch {
    error.value = tr('Could not send. Check the active Mango project or disable the outline.')
  }
}
function reset() {
  props.port?.reset()
  sample.value = undefined
  error.value = ''
  auto.value = false
}
function openChat() {
  props.port?.show()
  emit('close')
}
function download(url: string, name: string) {
  const a = document.createElement('a')
  a.href = url
  a.download = 'discord-' + name + (url.startsWith('data:image/webp') ? '.webp' : '.jpg')
  a.click()
}
</script>
<template>
  <div class="chat-design">
    <div class="line chat-destination">
      <MessagesSquare /><strong>{{ project.name }}</strong
      ><span class="space" /><small>{{ tr('Local draft') }}</small>
    </div>
    <template v-if="!sample && (!job || job.status === 'draft')">
      <template v-if="port">
        <label
          >{{ tr('What should Mango design?')
          }}<textarea
            autofocus
            rows="3"
            maxlength="2000"
            v-model="task"
            :placeholder="tr('Create a gaming lounge with text and voice channels.')"
            @keydown.ctrl.enter.prevent="send"
          />
        </label>
        <div class="idea-chips">
          <button
            type="button"
            @click="task = tr('Create a support category with questions, guides and a voice room.')"
          >
            {{ tr('Support area') }}
          </button>
          <button
            type="button"
            @click="task = tr('Design a night city banner and a matching fox icon in turquoise and violet.')"
          >
            {{ tr('Concept art') }}
          </button>
          <button type="button" @click="task = tr('Apply the Orbit style to all categories and channels.')">
            {{ tr('Restyle server') }}
          </button>
        </div>
        <label class="line"
          ><input type="checkbox" v-model="share" />{{
            tr('Share server, role, category and channel names and channel types')
          }}</label
        >
        <label class="line"
          ><input type="checkbox" v-model="auto" />{{
            tr('Apply this reply to the local draft automatically')
          }}</label
        >
        <p>
          {{
            tr(
              'Opens a new Mango chat with your request. Leave secrets out. You can also type /discord followed by a task in Mango.',
            )
          }}
        </p>
        <button type="button" class="primary" :disabled="!task.trim()" @click="send">
          <Send />{{ tr('Send to Mango') }}
        </button>
      </template>
      <p v-else>
        {{ tr('Open the plugin in Mango to send requests. Try these local artwork previews here.') }}
      </p>
      <h3><Sparkles />{{ tr('Try a concept') }}</h3>
      <div class="concept-grid">
        <button type="button" v-for="card in cards" :key="card.action.scene" @click="sample = [card.action]">
          <img alt="" :src="card.url" />{{ tr(card.action.scene) }}
        </button>
      </div>
    </template>
    <template v-else>
      <p v-if="job">{{ job.task }}</p>
      <p v-if="stale" role="alert">
        {{ tr('This draft changed. Start a new request to use the current layout.') }}
      </p>
      <p v-else-if="job?.status === 'waiting'" role="status">{{ tr('Waiting for Mango…') }}</p>
      <p v-else-if="job?.status === 'error'" role="alert">
        {{
          tr('Mango did not return a valid design. Read the reply in chat and try a more specific request.')
        }}
      </p>
      <p role="alert" v-else-if="preview?.error">{{ tr(preview.error) }}</p>
      <template v-else-if="preview?.data">
        <div v-if="preview.data.artwork.banner || preview.data.artwork.icon" class="concept-display">
          <img
            :src="preview.data.artwork.banner ?? project.studio?.banner"
            alt=""
            v-if="preview.data.artwork.banner || project.studio?.banner"
          />
          <img
            :src="preview.data.artwork.icon ?? project.studio?.icon"
            alt=""
            class="badge"
            v-if="preview.data.artwork.icon || project.studio?.icon"
          />
        </div>
        <div class="line" v-if="preview.data.artwork.banner || preview.data.artwork.icon">
          <button
            v-for="(url, name) in preview.data.artwork"
            :key="name"
            type="button"
            @click="download(url!, name)"
          >
            <Download />{{ tr(name) }}
          </button>
        </div>
        <div class="chat-changes scroll">
          <div v-for="(line, i) in preview.data.lines" :key="i">
            <small>{{ tr(line.label) }}</small
            ><span>{{
              line.label === 'Server banner' || line.label === 'Server icon' ? tr(line.detail) : line.detail
            }}</span>
          </div>
        </div>
        <p>{{ tr('One undo restores the entire draft. No Discord changes are sent.') }}</p>
        <button type="button" class="primary" @click="emit('apply', preview.data)">
          <Check />{{ tr('Apply to draft') }}
        </button>
      </template>
      <div class="line">
        <button type="button" v-if="job?.thread" @click="openChat">
          {{ tr('Open chat') }}
        </button>
        <button type="button" class="outline" @click="reset">
          {{ tr(job?.status === 'waiting' ? 'Ignore reply' : 'Back to request') }}
        </button>
      </div>
    </template>
    <p role="alert" class="warn" v-if="error">{{ error }}</p>
  </div>
</template>
