<script setup lang="ts">
import { useLocale } from './locale'
import { computed, ref } from 'vue'
import { labels } from './resourceLabels'
import { categoryAccess } from './categoryAccess'
import { accessNames, scopes } from './icons'
import { access, validate, type Config } from './model'

const tr = useLocale()
const props = defineProps<{ config: Config }>()
const start = ref(0)
const size = 5
const emit = defineEmits<{ apply: [Config] }>()
const draft = ref(validate(props.config))
const focus = ref<{ category: string; role?: string }>()
const selected = computed(() =>
  rows.value.find((row) => row.id === focus.value?.category)?.cells.find((cell) => cell.id === focus.value?.role),
)
const category = computed(() => draft.value.categories.find((c) => c.id === focus.value?.category))
const changes = computed(() =>
  draft.value.categories.flatMap((c, i) => {
    const old = props.config.categories[i]!
    if (
      c.access === old.access &&
      c.roles.length === old.roles.length &&
      c.roles.every((r) => old.roles.includes(r))
    )
      return []
    const roles = (ids: string[]) =>
      props.config.roles
        .filter((role) => ids.includes(role.id))
        .map((r) => r.name)
        .join(', ') || 'none'
    return [
      c.name +
        ' · ' +
        accessNames[old.access] +
        ' (' +
        roles(old.roles) +
        ') → ' +
        accessNames[c.access] +
        ' (' +
        roles(c.roles) +
        ')',
    ]
  }),
)

const roles = computed(() => labels(props.config.roles))
const columns = computed(() => [
  { id: undefined, label: '@everyone' },
  ...roles.value.slice(start.value, start.value + size),
])
const rows = computed(() => {
  const categories = labels(props.config.categories)
  return draft.value.categories.map((category, i) => ({
    ...categories[i]!,
    access: category.access,
    cells: columns.value.map((role) => ({
      id: role.id,
      label: categories[i]!.label + ' · ' + role.label,
      decision: categoryAccess(category, role.id),
    })),
  }))
})
function revealCell(event: FocusEvent) {
  if (event.target instanceof HTMLButtonElement && event.target.matches(':focus-visible'))
    event.target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
function moveCell(event: KeyboardEvent) {
  if (!(event.target instanceof HTMLButtonElement) || event.altKey || event.ctrlKey || event.metaKey) return
  const cell = event.target.closest('td')
  const row = cell?.closest('tr')
  if (!cell || !row) return
  const horizontal = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
  const vertical = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')
  if (!horizontal && !vertical) return
  event.preventDefault()
  const targetRow = vertical ? (vertical > 0 ? row.nextElementSibling : row.previousElementSibling) : row
  targetRow?.children[cell.cellIndex + horizontal]?.querySelector('button')?.focus()
}
</script>

<template>
  <p v-if="!rows.length">{{ tr('Add a category in Server design to preview access.') }}</p>
  <template v-else>
    <p>
      {{ tr('Each column shows @everyone alone or with one added role. This draft assumes members can view and post before category rules apply. It does not check live Discord permissions.') }}
    </p>
    <label v-if="roles.length > size"
      >{{ tr('Role columns') }}
      <select autofocus v-model="start" @change="focus = undefined">
        <option v-for="n in Math.ceil(roles.length / size)" :key="n" :value="(n - 1) * size">
          {{ (n - 1) * size + 1 }}–{{ Math.min(n * size, roles.length) }} · {{ roles[(n - 1) * size]?.label }} …
        </option>
      </select>
    </label>
    <div :key="start" class="scroll category-matrix">
      <table :aria-label="tr('Category access by role')">
        <thead>
          <tr>
            <th scope="col">{{ tr('Category') }}</th>
            <th
              v-for="(role, index) in columns"
              :key="role.id ?? '@everyone'"
              scope="col"
              :title="role.label"
              :aria-label="role.label"
            >
              <span class="role-heading"
                ><template v-if="index">{{ start + index }} · </template>{{ role.label }}</span
              >
            </th>
          </tr>
        </thead>
        <tbody @keydown="moveCell" @focusin="revealCell">
          <tr v-for="row in rows" :key="row.id">
            <th scope="row">
              {{ row.label
              }}<small class="line"><component :is="scopes[row.access]" />{{ tr(accessNames[row.access]) }}</small>
            </th>
            <td v-for="(cell, column) in row.cells" :key="cell.id ?? '@everyone'">
              <button
                type="button"
                :autofocus="roles.length <= size && row === rows[0] && column === 0"
                :data-access="cell.decision.status"
                :aria-pressed="selected === cell"
                :aria-label="cell.label + ' · ' + tr(cell.decision.status)"
                @click="focus = { category: row.id, role: cell.id }"
              >
                {{ tr(cell.decision.status) }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="access-detail" aria-live="polite">
      <template v-if="selected">
        <b>{{ selected.label }} · {{ tr(selected.decision.status) }}</b>
        <p>{{ selected.decision.reason.split(/(?<=\.) /).map(tr).join(' ') }}</p>
        <div v-if="category" class="studio-pair">
          <label
            >{{ tr('Category preset') }}<select v-model="category.access">
              <option v-for="a in access" :key="a" :value="a">{{ tr(accessNames[a]) }}</option>
            </select></label
          >
          <label v-if="selected.id" class="line"
            ><input
              type="checkbox"
              v-model="category.roles"
              :value="selected.id"
              :disabled="category.access === 'standard'"
            />
            {{
              category.access === 'private'
                ? 'Allow access'
                : category.access === 'standard'
                  ? 'All roles can post'
                  : 'Allow posting'
            }}</label
          >
        </div>
      </template>
      <template v-else
        >{{ tr('Use arrow keys to move. Select a cell to see which rule applies.') }}
        <p>{{ tr('Post allows reading and posting. Read allows reading only. Hidden means the category is invisible.') }}</p>
      </template>
    </div>
    <template v-if="changes.length">
      <div class="scroll bulk-review">
        <section v-for="(change, index) in changes" :key="index">{{ change }}</section>
      </div>
      <button type="button" class="primary" @click="emit('apply', draft)">{{ tr('Apply access changes') }}</button>
    </template>
  </template>
</template>
