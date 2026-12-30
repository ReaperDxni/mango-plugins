<script setup lang="ts">
import { useLocale } from './locale'
import { labels as resourceLabels } from './resourceLabels'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { Paintbrush, Hash, ChevronRight, Folder, Plus, Search, Shield, X, Link2, Upload, Download, Braces, PanelLeft } from '@lucide/vue'
import { sections, type Page } from './navigation'
import { kinds } from './icons'
import type { Config } from './model'

const tr = useLocale()
const props = defineProps<{ config: Config; workspace: boolean; bot: boolean; current: Page }>()
const emit = defineEmits<{
  close: [reason: 'dismiss' | 'select']
  page: [name: Page]
  select: [id: string]
  action: [name: string]
}>()
const dialog = ref<HTMLDialogElement>()
const field = ref<HTMLInputElement>()
const query = ref('')
const position = ref(0)
const list = ref<HTMLElement>()
const actions = [
  { name:'Add channel', icon:Plus, keywords:'create new kanal erstellen' },
  { name:'Channel designs', icon:Hash, keywords:'formatierung formatieren kanaldesign kanäle channel styles emoji symbols format names' },
  { name:'Design studio', icon:PanelLeft, keywords:'server icon branding banner messages embeds colors farben rollenfarben nachrichten templates' },
  { name:'Edit channels', icon:Hash, keywords:'bulk move multiple mehrere kanäle bearbeiten verschieben mehrfachedit' },
  { name:'Access matrix', icon:Shield, keywords:'category permissions role preview rollen zugriff berechtigungsmatrix zugriffsmatrix kategorien' },
  { name:'Add category', icon:Plus, keywords:'create new kategorie erstellen' },
  { name:'Add role', icon:Plus, keywords:'create new rolle erstellen' },
  { name:'Server preview', icon:PanelLeft, keywords:'vorschau' },
  { name:'Workspace', icon:Link2, keywords:'link save review changes file datei speichern verknüpfen' },
  { name:'Import configuration', icon:Upload, keywords:'importieren' },
  { name:'Export configuration', icon:Download, keywords:'exportieren' },
  { name:'CC setup copy', icon:Download, keywords:'cc einrichtung einrichtungskopie anpassen kompatibilität kompatibel' },
  { name:'Checkpoints', icon:Folder, keywords:'backup save restore draft sicherung sicherungspunkt wiederherstellen entwurf sichern' },
  { name:'Server styles', icon:Paintbrush, keywords:'category names design library styles formatting kategorien formatieren stilvorlagen serverstil' },
  { name:'Setups', icon:Folder, keywords:'templates vorlagen designs emoji symbole stilauswahl' },
  { name:'Mango chat', icon:Hash, keywords:'ai ki mango entwurf konzept concept art nachricht' },
  { name:'Link Discord', icon:Link2, keywords:'bot discord verbinden verknüpfen einladen' },
  { name:'Edit JSON', icon:Braces, keywords:'configuration' },
]
const categories = computed(() => resourceLabels(props.config.categories))
const matches = computed(() => {
  const term = query.value.toLowerCase().trim()
  const words = term.split(/\s+/)
  const pages = sections(props.bot).flatMap(s => s.items.map(item => ({
    ...item, key:'page:'+item.name, group:s.label, hint:item.name===props.current?'Current':'', run:()=>emit('page',item.name),
  })))
  const tools = actions.filter(a => a.name!=='Workspace' || props.workspace).map(a => ({
    ...a, key:'action:'+a.name, group:'Actions', hint:'', description:'', run:()=>emit('action',a.name),
  }))
  const resource = (id:string, name:string, group:string, hint:string, icon:typeof Folder) =>
    ({ key:group+':'+id, name, group, hint, icon, keywords:'', description:'', run:()=>emit('select',id) })
  const items = query.value.trim() ? [
    ...categories.value.map(c => resource(c.id,c.label,'Categories','',Folder)),
    ...props.config.categories.flatMap((c,i) => c.channels.map(ch => resource(ch.id,ch.name,'Channels',categories.value[i]!.label,kinds[ch.type]))),
    ...props.config.roles.map(r => resource(r.id,r.name,'Roles','',Shield)),
  ] : []
  const localized=[...pages,...tools].map(item=>({...item,name:tr(item.name),keywords:item.keywords+' '+item.name,hint:tr(item.hint)}))
  const results = [...localized,...items].filter(item => {
    if (term.startsWith('#') && item.group !== 'Channels') return false
    const text = [item.name, item.group, item.hint, item.keywords, item.description].join(' ').toLowerCase()
    return words.every(w => text.includes(w.replace(/^#/,'')))
  })
  // Prefer an exact name over descriptions and search terms.
  const exact = term.replace(/^#/, '')
  return results.sort((a,b) => Number(b.name.toLowerCase()===exact) - Number(a.name.toLowerCase()===exact))
})
watch([matches, query], ([items, term], [previous, oldTerm]) => {
  // A workspace refresh can remove a result without changing the query.
  if (term === oldTerm && position.value < 0) return
  const selected = previous[position.value]
  if (term === oldTerm && selected) {
    position.value = items.findIndex(item => item.key === selected.key)
    if (position.value >= 0) {
      // Inserting a result above the focused button can push it outside the list.
      nextTick(() => list.value?.querySelector('button:focus')?.scrollIntoView({block:'nearest'}))
      return
    }
    // Keep Enter inactive until the user chooses a new result.
    if (list.value?.contains(document.activeElement)) field.value?.focus()
  } else position.value = 0
  list.value?.scrollTo(0,0)
})
function move(delta:number) {
  const size = matches.value.length
  if (!size) return
  if (position.value < 0) position.value = delta > 0 ? 0 : size - 1
  else position.value = (position.value + delta + size) % size
  nextTick(() => list.value?.querySelector('[data-active=true]')?.scrollIntoView({block:'nearest'}))
}
function close(reason: 'dismiss' | 'select') {
  // Close the native dialog before unmounting so focus returns to its opener.
  dialog.value?.close()
  emit('close', reason)
}
function run(index:number) {
  const item = matches.value[index]
  if (!item) return
  close('select')
  item.run()
}
onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog ref="dialog" class="finder" :aria-label="tr('Find a task')" @cancel.prevent="close('dismiss')" @click.self="close('dismiss')">
    <div>
      <div class="line find-field">
        <Search />
        <input ref="field" autofocus type="text" :aria-label="tr('Search tasks, channels and roles')" :placeholder="tr('Search tasks, channels and roles')"
          v-model="query" @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)"
          @keydown.enter.prevent="run(position)">
        <button :aria-label="tr('Close search')" @click="close('dismiss')"><X/></button>
      </div>
      <div class="scroll find-list" ref="list">
        <div aria-live="polite" aria-atomic="true">
          <p v-if="!matches.length">{{ tr('No matches. Try a channel name or “welcome”.') }}</p>
          <span v-else-if="position < 0" class="sr-only">{{ tr('Result unavailable. Use the arrow keys to select another result.') }}</span>
          <span v-else class="sr-only">
            {{ [matches[position]?.name, matches[position]?.group, matches[position]?.hint, (position + 1) + ' of ' + matches.length].filter(Boolean).join(' · ') }}
          </span>
        </div>
        <template v-for="(item,i) in matches" :key="item.key">
          <small v-if="item.group!==matches[i-1]?.group">{{ tr(item.group) }}</small>
          <button :aria-label="item.name" :aria-description="[item.group,item.hint].filter(Boolean).join(' · ')" :data-active="i===position" @focus="position=i" @click="run(i)">
            <component :is="item.icon"/><span>{{ item.name }}</span><span class="space"/>
            <span class="hint">{{ item.hint }}</span><ChevronRight/>
          </button>
        </template>
      </div>
    </div>
  </dialog>
</template>
