<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { labels } from './resourceLabels'
import { categoryAccess, type CategoryAccess } from './categoryAccess'
import { accessNames, scopes } from './icons'
import type { Config } from './model'

const props = defineProps<{ config: Config }>()
const start = ref(0)
const size = 5
const selected = shallowRef<{ label: string; decision: CategoryAccess }>()

const roles = computed(() => labels(props.config.roles))
const columns = computed(() => [
  { id: undefined, label: '@everyone' }, ...roles.value.slice(start.value, start.value + size),
])
const rows = computed(() => {
  const categories = labels(props.config.categories)
  return props.config.categories.map((category, i) => ({
    ...categories[i]!, access: category.access,
    cells: columns.value.map(role => ({
      id: role.id, label: categories[i]!.label + ' · ' + role.label,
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
  <p v-if="!rows.length">Add a category in Server design to preview access.</p>
  <template v-else>
    <p>Each column shows @everyone alone or with one added role. This draft assumes members can view and post before category rules apply. It does not check live Discord permissions.</p>
    <label v-if="roles.length > size">Role columns
      <select autofocus v-model="start" @change="selected = undefined">
        <option v-for="n in Math.ceil(roles.length / size)" :key="n" :value="(n-1)*size">
          {{ (n-1)*size+1 }}–{{ Math.min(n*size,roles.length) }} · {{ roles[(n-1)*size]?.label }} …
        </option>
      </select>
    </label>
    <div :key="start" class="scroll category-matrix">
      <table aria-label="Category access by role">
        <thead><tr><th scope="col">Category</th><th v-for="(role, index) in columns" :key="role.id ?? '@everyone'" scope="col" :title="role.label" :aria-label="role.label">
          <span class="role-heading"><template v-if="index">{{ start + index }} · </template>{{ role.label }}</span>
        </th></tr></thead>
        <tbody @keydown="moveCell" @focusin="revealCell">
          <tr v-for="row in rows" :key="row.id">
            <th scope="row">{{ row.label }}<small class="line"><component :is="scopes[row.access]" />{{ accessNames[row.access] }}</small></th>
            <td v-for="(cell, column) in row.cells" :key="cell.id ?? '@everyone'">
              <button type="button" :autofocus="roles.length <= size && row === rows[0] && column === 0" :data-access="cell.decision.status" :aria-pressed="selected === cell"
                :aria-label="cell.label + ' · ' + cell.decision.status" @click="selected = cell">{{ cell.decision.status }}</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="access-detail" aria-live="polite">
      <template v-if="selected">
        <b>{{ selected.label }} · {{ selected.decision.status }}</b>
        <p>{{ selected.decision.reason }}</p>
      </template>
      <template v-else>Use arrow keys to move. Select a cell to see which rule applies.
        <p>Post allows reading and posting. Read allows reading only. Hidden means the category is invisible.</p>
      </template>
    </div>
  </template>
</template>
