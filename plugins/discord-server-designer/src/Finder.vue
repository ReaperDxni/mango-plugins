<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { ChevronRight, Folder, Plus, Search, Shield, X, Link2, Upload, Download, Braces, PanelLeft } from '@lucide/vue'
import { sections, type Page } from './navigation'
import { kinds } from './icons'
import type { Config } from './model'

const props = defineProps<{ config: Config; workspace: boolean; bot: boolean; current: Page }>()
const emit = defineEmits<{
  close: []
  page: [name: Page]
  select: [id: string]
  action: [name: string]
}>()
const dialog = ref<HTMLDialogElement>()
const query = ref('')
const position = ref(0)
const list = ref<HTMLElement>()
const actions = [
  { name:'Add channel', icon:Plus, keywords:'create new kanal erstellen' },
  { name:'Add category', icon:Plus, keywords:'create new kategorie erstellen' },
  { name:'Add role', icon:Plus, keywords:'create new rolle erstellen' },
  { name:'Server preview', icon:PanelLeft, keywords:'vorschau' },
  { name:'Workspace', icon:Link2, keywords:'link save review changes file datei speichern verknüpfen' },
  { name:'Import configuration', icon:Upload, keywords:'importieren' },
  { name:'Export configuration', icon:Download, keywords:'exportieren' },
  { name:'Edit JSON', icon:Braces, keywords:'configuration' },
]
const matches = computed(() => {
  const term = query.value.toLowerCase().trim()
  const words = term.split(/\s+/)
  const pages = sections(props.bot).flatMap(s => s.items.map(item => ({
    ...item, group:s.label, hint:item.name===props.current?'Current':'', run:()=>emit('page',item.name),
  })))
  const tools = actions.filter(a => a.name!=='Workspace' || props.workspace).map(a => ({
    ...a, group:'Actions', hint:'', description:'', run:()=>emit('action',a.name),
  }))
  const resource = (id:string, name:string, group:string, hint:string, icon:typeof Folder) =>
    ({ name, group, hint, icon, keywords:'', description:'', run:()=>emit('select',id) })
  const items = query.value.trim() ? [
    ...props.config.categories.map(c => resource(c.id,c.name,'Categories','',Folder)),
    ...props.config.categories.flatMap(c => c.channels.map(ch => resource(ch.id,ch.name,'Channels',c.name,kinds[ch.type]))),
    ...props.config.roles.map(r => resource(r.id,r.name,'Roles','',Shield)),
  ] : []
  const results = [...pages,...tools,...items].filter(item => {
    if (term.startsWith('#') && item.group !== 'Channels') return false
    const text = [item.name, item.group, item.hint, item.keywords, item.description].join(' ').toLowerCase()
    return words.every(w => text.includes(w.replace(/^#/,'')))
  })
  // Prefer an exact name over descriptions and search terms.
  const exact = term.replace(/^#/, '')
  return results.sort((a,b) => Number(b.name.toLowerCase()===exact) - Number(a.name.toLowerCase()===exact))
})
watch(matches, () => { position.value = 0; list.value?.scrollTo(0,0) })
function move(delta:number) {
  const size = matches.value.length
  if (!size) return
  position.value = (position.value + delta + size) % size
  nextTick(() => list.value?.querySelector('[data-active=true]')?.scrollIntoView({block:'nearest'}))
}
function close() {
  // Close the native dialog before unmounting so focus returns to its opener.
  dialog.value?.close()
  emit('close')
}
function run(index:number) {
  const item = matches.value[index]
  if (!item) return
  close()
  item.run()
}
onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog ref="dialog" class="finder" aria-label="Find a task" @cancel.prevent="close" @click.self="close">
    <div>
      <div class="line find-field">
        <Search />
        <input autofocus type="text" aria-label="Search tasks, channels and roles" placeholder="Search tasks, channels and roles"
          v-model="query" @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)"
          @keydown.enter.prevent="run(position)">
        <span class="sr-only" aria-live="polite">{{ matches[position]?.name }} · {{ matches.length }} matches</span>
        <button aria-label="Close search" @click="close"><X/></button>
      </div>
      <div class="scroll find-list" ref="list">
        <p v-if="!matches.length">No matches. Try a channel name or “welcome”.</p>
        <template v-for="(item,i) in matches" :key="i">
          <small v-if="item.group!==matches[i-1]?.group">{{ item.group }}</small>
          <button :aria-label="item.name" :data-active="i===position" @focus="position=i" @click="run(i)">
            <component :is="item.icon"/><span>{{ item.name }}</span><span class="space"/>
            <span class="hint">{{ item.hint }}</span><ChevronRight/>
          </button>
        </template>
      </div>
    </div>
  </dialog>
</template>
