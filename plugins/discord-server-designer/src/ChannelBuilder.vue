<script setup lang="ts">
import { useLocale } from './locale'
import { computed, ref, watch } from 'vue'
import { Plus, WandSparkles } from '@lucide/vue'
import { labels as resourceLabels } from './resourceLabels'
import { labels, kinds } from './icons'
import { categoryStyle, createNames, iconFor, suggestions, type Format } from './channelDesign'
import { channelSets, missingIdeas } from './channelSets'
import { types, type Config, type Kind } from './model'
import type { DocumentStore } from './projects'
import NameDesigner from './NameDesigner.vue'

const tr = useLocale()
const props = defineProps<{ styleStore?: DocumentStore; config: Config; initial: string }>()
const emit = defineEmits<{ create: [categoryId: string, type: Kind, names: string[]] }>()
const name = ref('')
const multiple = ref(false)
const parent = ref(props.initial)
const kind = ref<Kind>('text')
const categories = computed(() => resourceLabels(props.config.categories))
const category = computed(() => props.config.categories.find((c) => c.id === parent.value)!)
const capacity = computed(() =>
  Math.min(
    50 - category.value.channels.length,
    500 - props.config.categories.reduce((n, c) => n + c.channels.length + 1, 0),
  ),
)
const matched = computed(() => categoryStyle(category.value))
const design = ref<Format>({ style: matched.value, letterCase: 'Original', pattern: '{icon}・{name}' })
let manual = false
function updateDesign(value: Format) {
  manual = true
  design.value = value
}
watch(parent, () => {
  if (!manual) design.value = { ...design.value, style: matched.value }
})
const lines = computed(() =>
  name.value
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean),
)
const sets = computed(() =>
  channelSets(kind.value, category.value).map((set) => ({
    ...set,
    title: tr(set.title),
    names: set.names.map(tr),
  })),
)
const setIndex = ref(0)
watch([parent, kind], () => {
  setIndex.value = 0
})
const selectedSet = computed(() => sets.value[setIndex.value] ?? sets.value[0]!)
const ideas = computed(() =>
  suggestions(
    kind.value,
    category.value,
    multiple.value ? selectedSet.value.names : [],
    design.value,
    tr,
  ).slice(0, 8),
)
const group = computed(() => {
  if (!multiple.value) return
  try {
    const names = missingIdeas(selectedSet.value.names, name.value, category.value, kind.value, design.value)
    const shortage = names.length + lines.value.length - capacity.value
    return { names, shortage }
  } catch {
    return { error: 'Check the names and style before adding this set.' }
  }
})
function addGroup() {
  const result = group.value
  if (result?.names?.length && result.shortage <= 0) name.value = [...lines.value, ...result.names].join('\n')
}
function pickIdea(idea: string) {
  if (!multiple.value) name.value = idea
  else
    name.value = (
      lines.value.includes(idea) ? lines.value.filter((s) => s !== idea) : [...lines.value, idea]
    ).join('\n')
}
const proposal = computed(() => {
  if (lines.value.length > capacity.value)
    return {
      error: 'Space for ' + capacity.value + ' more channels here. Check the category and server limits.',
    }
  try {
    return { result: createNames(name.value, category.value, kind.value, design.value) }
  } catch (e) {
    return { error: (e as Error).message }
  }
})
const total = computed(() => proposal.value.result?.names.length ?? 0)
function submit() {
  if (proposal.value.result?.names.length)
    emit('create', parent.value, kind.value, proposal.value.result.names)
}
defineExpose({ submit })
</script>
<template>
  <div class="channel-builder">
    <div class="studio-stack">
      <label v-if="!multiple"
        >Name<input autofocus required v-model="name" maxlength="100" :placeholder="tr('general')"
      /></label>
      <label v-else
        >{{ tr('Channel names, one per line')
        }}<textarea
          autofocus
          required
          v-model="name"
          :rows="Math.min(6, Math.max(3, lines.length))"
          maxlength="5100"
        />
      </label>
      <div class="channel-selects">
        <label
          >{{ tr('Category')
          }}<select v-model="parent" required :title="category.name">
            <option v-for="c in categories" :key="c.id" :value="c.id">{{ c.label }}</option>
          </select></label
        >
        <label
          >{{ tr('Channel type')
          }}<select v-model="kind">
            <option v-for="t in types" :key="t" :value="t">{{ tr(labels[t]) }}</option>
          </select></label
        >
      </div>
      <div class="line">
        <label class="line"
          ><input
            type="checkbox"
            v-model="multiple"
            :disabled="multiple && lines.length > 1"
            :title="
              multiple && lines.length > 1
                ? 'Keep one name or clear the list to return to a single channel.'
                : undefined
            "
            @change="name = lines.join('\n')"
          />{{ tr('Create several at once') }}</label
        >
        <button type="button" class="clear-names" v-if="multiple && name" @click="name = ''">
          {{ tr('Clear') }}
        </button>
      </div>
      <div v-if="group" class="set-picker">
        <label
          >{{ tr('Channel set') }}
          <select v-model="setIndex">
            <option v-for="(set, i) in sets" :key="set.title" :value="i">{{ set.title }}</option>
          </select>
        </label>
        <small v-if="group.error" class="warn">{{ group.error }}</small>
        <template v-else-if="group.names">
          <p v-if="!group.names.length">{{ tr('All names in this set are already included.') }}</p>
          <template v-else>
            <p>{{ group.names.join(' · ') }}</p>
            <small v-if="group.shortage > 0" class="warn">{{
              tr('Not enough room for this set. Choose individual ideas below.')
            }}</small>
            <button type="button" v-else class="outline" @click="addGroup">
              <Plus />{{
                tr(group.names.length === 1 ? 'Add {n} missing name' : 'Add {n} missing names').replace(
                  '{n}',
                  String(group.names.length),
                )
              }}
            </button>
          </template>
        </template>
      </div>
      <template v-if="ideas.length">
        <h3><WandSparkles />{{ tr('Channel ideas') }}</h3>
        <div class="idea-chips">
          <button
            type="button"
            v-for="idea in ideas"
            :key="idea"
            :aria-pressed="lines.includes(idea)"
            @click="pickIdea(idea)"
          >
            {{ iconFor(idea, kind) }} {{ idea }}
          </button>
        </div>
      </template>
      <p v-if="proposal.error" class="warn" role="alert">{{ tr(proposal.error) }}</p>
    </div>
    <div class="studio-stack">
      <NameDesigner
        :store="styleStore"
        :key="parent"
        :model-value="design"
        @update:model-value="updateDesign"
        :index="category.channels.length + 1"
        :name="lines[0] || ideas[0] || 'general'"
        :kind="kind"
      />
      <small v-if="matched !== 'Plain' && matched === design.style" class="match-notice"
        >{{ tr('Matches the') }} {{ matched }} {{ tr('style in this category.') }}</small
      >
      <div
        v-if="multiple && total"
        class="bulk-review scroll"
        role="region"
        :aria-label="tr('New channels')"
        tabindex="0"
      >
        <section v-for="(label, i) in proposal.result?.names" :key="i" class="line">
          <component :is="kinds[kind]" />{{ label }}
        </section>
      </div>
      <p v-if="proposal.result?.duplicates.length" class="warn">
        {{ tr('Repeated names ·') }} {{ proposal.result.duplicates.join(', ') }}
      </p>
    </div>
  </div>
  <button class="primary" :disabled="!total">
    {{
      multiple && total !== 1 ? tr('Create {n} channels').replace('{n}', String(total)) : tr('Create channel')
    }}
  </button>
</template>
