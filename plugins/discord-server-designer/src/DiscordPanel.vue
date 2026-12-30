<script setup lang="ts">
import { shallowRef, ref, computed, onScopeDispose } from 'vue'
import { Link2, ExternalLink, Unlink, Upload, RefreshCw, Check } from '@lucide/vue'
import { guildId, discordURL } from './discordLink'
import { parseObservation, type Observation, snowflake } from '../engine/core/observation.ts'
import { snapshotByteLimit } from '../engine/core/snapshot.ts'
import type { Workspace } from './workspace'
import { useLocale } from './locale'
const tr = useLocale()
const props = defineProps<{ linked: string; workspace?: Workspace; path: string; project: string }>()
const emit = defineEmits<{ link: [value: string]; compare: [capture?: Observation] }>()
const input = ref(props.linked)
const app = ref('')
const status = ref('')
const busy = ref(false)
const loaded = shallowRef<Observation>()
let disposed = false
onScopeDispose(() => {
  disposed = true
})
const file = ref<HTMLInputElement>()
const id = computed(() => {
  try {
    return guildId(input.value)
  } catch {
    return ''
  }
})
const install = computed(() =>
  snowflake.safeParse(app.value.trim()).success && props.linked ? discordURL(props.linked, app.value) : '',
)
function open(url: string) {
  if (props.workspace?.browse) props.workspace.browse(url)
  else window.open(url, '_blank', 'noopener,noreferrer')
}
function save(value: string) {
  loaded.value = undefined
  input.value = value
  status.value = ''
  app.value = ''
  emit('link', value)
}
async function capture(picked?: File) {
  if (busy.value) return
  loaded.value = undefined
  busy.value = true
  status.value = ''
  try {
    if (picked && picked.size > snapshotByteLimit) throw Error()
    const source = picked
      ? new TextDecoder('utf-8', { fatal: true }).decode(await picked.arrayBuffer())
      : await props.workspace!.read(props.path)
    const data = parseObservation(source)
    if (disposed || props.workspace?.active === false) return
    if (props.linked && props.linked !== data.guildId) {
      status.value = 'This capture belongs to another server.'
      return
    }
    if (props.linked) emit('compare', data)
    else loaded.value = data
  } catch {
    status.value = 'No valid capture found. Choose an operator observation file.'
  } finally {
    busy.value = false
    if (file.value) file.value.value = ''
  }
}
</script>
<template>
  <div class="chat-design">
    <div class="line chat-destination">
      <Link2 /><strong>{{ project }}</strong
      ><span class="space" /><small>{{ tr(linked ? 'Server linked' : 'Not linked') }}</small>
    </div>
    <template v-if="!linked">
      <label
        >{{ tr('Discord channel link or server ID')
        }}<input
          autofocus
          v-model="input"
          placeholder="https://discord.com/channels/…"
          maxlength="512"
          @keydown.enter.prevent="id && save(id)"
      /></label>
      <p>
        {{
          tr(
            'In Discord, right-click a channel and copy its link. Use a server you manage. Never paste a token.',
          )
        }}
      </p>
      <p v-if="input && !id" class="warn">{{ tr('Paste a Discord channel link or a server ID.') }}</p>
      <button type="button" class="primary" @click="save(id)" :disabled="!id || busy">
        <Link2 />{{ tr('Link server') }} {{ id }}
      </button>
    </template>
    <template v-else>
      <div class="line discord-id">
        <Check />{{ linked }}<span class="space" /><button type="button" :disabled="busy" @click="save('')">
          <Unlink />{{ tr('Unlink') }}
        </button>
      </div>
      <button type="button" class="primary" @click="open(discordURL(linked))">
        <ExternalLink />{{ tr('Open in Discord') }}
      </button>
      <details>
        <summary>{{ tr('Invite a bot') }}</summary>
        <label>{{ tr('Application ID') }}<input inputmode="numeric" v-model="app" maxlength="20" /></label>
        <p>
          {{
            tr(
              'Discord opens the selected server for approval. The invitation requests zero extra permissions.',
            )
          }}
        </p>
        <div class="line">
          <button type="button" @click="open('https://discord.com/developers/applications')">
            {{ tr('Developer portal') }}
          </button>
          <button class="outline" type="button" :disabled="!install" @click="open(install)">
            <ExternalLink />{{ tr('Invite a bot') }}
          </button>
        </div>
      </details>
    </template>
    <div class="divider" />
    <h3>{{ tr('Compare server') }}</h3>
    <p>
      {{
        tr(
          'A link saves the server ID locally. Load a capture from the separate operator to compare channels and roles. No login or live changes here.',
        )
      }}
    </p>
    <div class="line">
      <input
        type="file"
        ref="file"
        accept=".json,application/json"
        hidden
        :aria-label="tr('Server capture')"
        @change="file?.files?.[0] && capture(file.files[0])"
      />
      <button type="button" class="outline" :disabled="busy" @click="file?.click()">
        <Upload />{{ tr('Load capture') }}
      </button>
      <button v-if="workspace" type="button" class="outline" :disabled="busy" @click="capture()">
        <RefreshCw />{{ tr('Latest from project') }}
      </button>
    </div>
    <template v-if="loaded">
      <strong>{{ loaded.name }} · {{ loaded.guildId }}</strong>
      <button type="button" class="primary" @click="emit('compare', loaded)">
        {{ tr('Link and compare') }}
      </button>
    </template>
    <small v-if="workspace">{{ path }}</small>
    <p class="warn" role="alert" v-if="status">{{ tr(status) }}</p>
  </div>
</template>
