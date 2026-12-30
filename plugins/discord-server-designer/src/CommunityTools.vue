<script setup lang="ts">
import { useLocale } from './locale'
import { computed, ref, watch } from 'vue'
import {
  bugInput,
  bugTransitions,
  suggestionTransitions,
  knowledgeKinds,
  updateKinds,
  type UpdateKind,
} from '../engine/community/index'
import {
  defaultProtectionConfig,
  simulateProtection,
  type ProtectionEvent,
} from '../engine/moderation/protection'
import { publicChannels, type Session } from './administration'
import { downloadJson } from './download'
import type { Config } from './model'
import type { Module } from './navigation'

const tr = useLocale()
const props = defineProps<{
  session: Session
  actor: string
  staff: boolean
  muted: boolean
  revision: number
  config: Config
}>()
const emit = defineEmits<{ run: [action: () => void]; go: [name: Module] }>()
const pages = {
  staff: 'Staff workspace',
  knowledgeBase: 'Knowledge base',
  bugs: 'Bug reports',
  suggestions: 'Suggestions',
  giveaways: 'Giveaways',
  selfRoles: 'Notification roles',
  updates: 'Updates',
  protection: 'Spam & raids',
}
const page = ref<keyof typeof pages>(props.staff ? 'staff' : 'knowledgeBase')
const disabled = computed(
  () => page.value !== 'staff' && page.value !== 'protection' && !props.session.extensions[page.value],
)
const title = ref(''),
  body = ref(''),
  extra = ref(''),
  notes = ref<Record<number, string>>({})
const minutes = ref(30),
  winners = ref(1),
  query = ref('')
const kind = ref<(typeof knowledgeKinds)[number]>('FAQ')
const updateKind = ref<UpdateKind>('Announcement')
const destinations = computed(() => publicChannels(props.config))
const channelId = ref(destinations.value[0]?.id ?? '')
const status = ref('')
watch(page, () => {
  title.value = body.value = extra.value = status.value = ''
  notes.value = {}
})
function run(action: () => unknown, clear = false) {
  status.value = ''
  if (disabled.value || props.muted) return
  emit('run', () => {
    action()
    status.value = 'Recorded in this simulation.'
    if (clear) title.value = body.value = extra.value = benefit.value = ''
  })
}
function submit() {
  const { session: s, actor: a } = props
  run(() => {
    const input = { title: title.value, description: body.value }
    switch (page.value) {
      case 'knowledgeBase':
        return s.knowledge.create(a, {
          title: input.title,
          body: body.value,
          kind: kind.value,
          category: extra.value || 'General',
          tags: [],
          affectedVersions: [],
        })
      case 'bugs':
        return s.bugs.submit(a, bugInput.parse({ ...input, steps: extra.value }))
      case 'suggestions':
        return s.suggestions.submit(a, { ...input, problem: extra.value, improvement: benefit.value })
      case 'giveaways':
        return s.giveaways.create(a, {
          title: input.title,
          prize: body.value,
          winnerCount: winners.value,
          startsAt: s.cases.minute,
          endsAt: s.cases.minute + minutes.value,
        })
      case 'updates':
        return s.updates!.create(a, {
          title: input.title,
          body: body.value,
          kind: updateKind.value,
          channelId: channelId.value,
        })
    }
  }, true)
}
const benefit = ref('')
watch(page, () => {
  benefit.value = ''
})
const panels = computed(() => {
  props.revision
  return props.session.selfRoles?.current(props.actor)
})
const rules = ref(structuredClone(defaultProtectionConfig))
const scenario = ref<'joins' | 'repeat' | 'mentions' | 'flood' | 'links'>('joins')
const count = ref(6)
const inspection = computed(() => {
  const events: ProtectionEvent[] = Array.from({ length: Math.min(50, Math.max(1, count.value)) }, (_, at) =>
    scenario.value === 'joins'
      ? { type: 'join', memberId: 'member-' + at, at }
      : {
          type: 'message',
          memberId: 'visitor',
          at,
          content:
            scenario.value === 'mentions'
              ? '<@123456789012345678>'
              : scenario.value === 'links'
                ? 'https://blocked.example/post'
                : scenario.value === 'repeat'
                  ? 'Same text'
                  : 'Post ' + at,
        },
  )
  try {
    return simulateProtection(JSON.parse(JSON.stringify(rules.value)), events)
  } catch {
    return null
  }
})
const queues = computed(() => {
  props.revision
  if (!props.staff || page.value !== 'staff') return []
  const { actor: a, session: s } = props
  return [
    [
      'Moderation',
      s.cases
        .history(a)
        .filter((c) => ['open', 'claimed', 'investigating', 'appealed'].includes(c.status))
        .map((c) => c.target + ' · ' + c.status),
    ],
    [
      'Tickets',
      s.tickets
        .list(a)
        .filter((t) => !t.closed)
        .map((t) => t.subject),
    ],
    [
      'Events',
      s.activities
        .events(a)
        .filter((e) => e.status === 'Upcoming')
        .map((e) => e.title),
    ],
    [
      'Polls',
      s.activities
        .polls(a)
        .filter((p) => !p.closed)
        .map((p) => p.question),
    ],
    [
      'bugs',
      s.bugs
        .queue(a)
        .filter((b) => b.review || b.urgent)
        .map((b) => b.title),
    ],
    [
      'suggestions',
      s.suggestions
        .queue(a)
        .filter((x) => x.status === 'Pending Review')
        .map((x) => x.title),
    ],
    [
      'knowledgeBase',
      s.knowledge
        .manage(a)
        .filter((k) => k.publishedRevision !== k.revision)
        .map((k) => k.title),
    ],
    [
      'giveaways',
      s.giveaways
        .manage(a)
        .filter((g) => g.canDraw || g.canEnd || g.canActivate || g.canSchedule)
        .map((g) => g.input.title),
    ],
    [
      'updates',
      s.updates
        ?.manage(a)
        .filter((u) => u.status !== 'Cancelled' && u.status !== 'Published')
        .map((u) => u.input.title) ?? [],
    ],
  ] as const
})
function open(key: (typeof queues.value)[number][0]) {
  if (key === 'Moderation' || key === 'Tickets' || key === 'Events' || key === 'Polls') emit('go', key)
  else page.value = key
}
</script>
<template>
  <div class="idea-chips">
    <button
      v-for="(label, key) in pages"
      :key="key"
      type="button"
      :aria-pressed="page === key"
      @click="page = key"
    >
      {{ label }}
    </button>
  </div>
  <h3>{{ pages[page] }}</h3>
  <p v-if="disabled">
    {{ tr('This extension is off. Enable it in the linked project\'s config/extensions.json to record changes.') }}
  </p>
  <p v-if="status" role="status">{{ status }}</p>
  <template v-if="page === 'staff'">
    <p v-if="!staff">{{ tr('Choose an active staff profile to review the queues.') }}</p>
    <div v-else class="admin-grid">
      <button v-for="[key, items] in queues" :key="key" class="admin-tile" @click="open(key)">
        <div>
          <b>{{ key in pages ? pages[key as keyof typeof pages] : key }} · {{ items.length }}</b>
          <p>{{ items.slice(0, 3).join(' · ') || 'Nothing pending' }}</p>
        </div>
      </button>
    </div>
  </template>
  <template v-else-if="page === 'protection'">
    <div class="admin-box">
      <label
        >{{ tr('Scenario') }}<select v-model="scenario">
          <option v-for="key in ['joins', 'repeat', 'mentions', 'flood', 'links']" :key="key">{{ key }}</option>
        </select></label
      >
      <label>{{ tr('Sample events, one per second') }}<input type="number" min="1" max="50" v-model.number="count" /></label>
      <label class="line"
        ><input type="checkbox" v-model="rules[scenario].enabled" />{{ tr('Enable') }} {{ scenario }} {{ tr('rule') }}</label
      >
      <div class="admin-grid">
        <label
          >{{ tr('Threshold') }}<input type="number" min="1" max="1000" v-model.number="rules[scenario].threshold"
        /></label>
        <label
          >{{ tr('Window in seconds') }}<input
            type="number"
            min="1"
            max="86400"
            v-model.number="rules[scenario].windowSeconds"
        /></label>
      </div>
      <p v-if="!inspection">{{ tr('Check thresholds and time windows.') }}</p>
      <template v-else>
        <strong>{{ inspection.findings.length }} {{ tr('findings ·') }} {{ inspection.outcomes.length }} {{ tr('events') }}</strong>
        <p v-for="(f, i) in inspection.findings" :key="i">{{ f.at }}s · {{ f.ruleId }} · {{ f.explanation }}</p>
        <button class="outline" @click="downloadJson('protection.json', JSON.stringify(rules, null, 2))">
          {{ tr('Export rules') }}
        </button>
      </template>
    </div>
  </template>
  <template v-else-if="page === 'selfRoles'">
    <p v-if="!panels?.panels.length">
      {{ tr('Use a CC project with verification and self-roles.json, or a demo with three roles and an unrestricted third role.') }}
    </p>
    <div v-for="panel in panels?.panels" :key="panel.id" class="admin-box">
      <h3>{{ panel.title }}</h3>
      <div v-for="r in panel.roles" :key="r.roleId">
        <b>{{ config.roles.find((role) => role.id === r.roleId)?.name }}</b>
        <p>{{ r.description }} · {{ r.reason }}</p>
        <button
          class="outline"
          :disabled="disabled || muted || !r.allowed"
          @click="run(() => session.selfRoles![r.action](actor, r.roleId, panels!.revision))"
        >
          {{ r.selected ? 'Remove role' : 'Add notification role' }}
        </button>
      </div>
    </div>
  </template>
  <template v-else>
    <p v-if="!staff && ['updates', 'knowledgeBase', 'giveaways'].includes(page)">
      {{ tr('Switch to staff to create and manage entries.') }}
    </p>
    <div v-if="!disabled && !muted && (staff || page === 'bugs' || page === 'suggestions')" class="admin-box">
      <label v-if="page === 'knowledgeBase'"
        >{{ tr('Article type') }}<select v-model="kind">
          <option v-for="k in knowledgeKinds" :key="k">{{ k }}</option>
        </select></label
      >
      <template v-if="page === 'updates'">
        <label
          >{{ tr('Update type') }}<select v-model="updateKind">
            <option v-for="k in updateKinds" :key="k">{{ k }}</option>
          </select></label
        >
        <label
          >{{ tr('Channel') }}<select v-model="channelId">
            <option v-for="c in destinations" :value="c.id" :key="c.id">{{ c.name }}</option>
          </select></label
        >
      </template>
      <label>{{ tr('Title') }}<input v-model="title" maxlength="100" /></label>
      <label
        >{{ page === 'giveaways' ? 'Prize' : 'Description'
        }}<textarea v-model="body" :maxlength="page === 'giveaways' ? 500 : 2000" />
      </label>
      <label v-if="page === 'bugs' || page === 'suggestions' || page === 'knowledgeBase'"
        >{{ page === 'bugs' ? 'Steps to reproduce' : page === 'suggestions' ? 'Problem' : 'Category'
        }}<input v-model="extra" maxlength="1000"
      /></label>
      <label v-if="page === 'suggestions'"
        >{{ tr('Expected improvement') }}<input v-model="benefit" maxlength="1000"
      /></label>
      <label v-if="page === 'giveaways'"
        >{{ tr('Winners') }}<input type="number" min="1" max="100" v-model.number="winners"
      /></label>
      <label v-if="page === 'giveaways' || page === 'updates'"
        >{{ tr('Minutes from now') }}<input type="number" min="1" v-model.number="minutes"
      /></label>
      <button class="primary" :disabled="!title.trim() || !body.trim()" @click="submit">
        {{ page === 'bugs' ? 'Report bug' : page === 'suggestions' ? 'Submit suggestion' : 'Create draft' }}
      </button>
    </div>
    <template v-if="page === 'knowledgeBase'">
      <template v-if="staff">
        <div v-for="k in session.knowledge.manage(actor)" :key="k.id" class="admin-box">
          <h3>{{ k.title }} {{ tr('· Revision') }} {{ k.revision }}</h3>
          <p>{{ k.body }}</p>
          <button
            v-if="!disabled && !k.publication"
            class="primary"
            @click="run(() => session.knowledge.publish(actor, k.id, k.revision))"
          >
            {{ tr('Publish article') }}
          </button>
          <label>{{ tr('Revised body') }}<textarea v-model="notes[k.id]" maxlength="4000" /></label>
          <button
            class="outline"
            :disabled="disabled || !notes[k.id]"
            @click="
              run(() =>
                session.knowledge.revise(actor, k.id, k.revision, {
                  title: k.title,
                  kind: k.kind,
                  body: notes[k.id]!,
                  category: k.category,
                  tags: k.tags,
                  affectedVersions: k.affectedVersions,
                }),
              )
            "
          >
            {{ tr('Save revision') }}
          </button>
        </div>
      </template>
      <label>{{ tr('Find an article') }}<input type="search" v-model="query" /></label>
      <div
        class="admin-box"
        v-for="k in session.knowledge
          .published(actor)
          .filter((k) => (k.title + ' ' + k.body).toLowerCase().includes(query.toLowerCase()))"
        :key="k.id"
      >
        <h3>{{ k.title }}</h3>
        <p>{{ k.body }}</p>
        <div class="idea-chips">
          <button
            v-for="choice in ['helpful', 'unhelpful'] as const"
            :key="choice"
            :disabled="disabled || muted"
            :aria-pressed="choice === k.rating"
            @click="run(() => session.knowledge.rate(actor, k.id, k.revision, choice))"
          >
            {{ choice }}
          </button>
        </div>
      </div>
    </template>
    <template v-if="page === 'bugs'">
      <div
        v-for="b in staff ? session.bugs.manage(actor) : session.bugs.mine(actor)"
        :key="b.id"
        class="admin-box"
      >
        <h3>{{ b.label }} · {{ b.input.title }} · {{ b.status }}</h3>
        <p>{{ b.input.description }}</p>
        <p>{{ b.assessment.outcome }} · {{ b.assessment.quality }}% · {{ b.assessment.requests.join(' ') }}</p>
        <template v-if="staff && !disabled">
          <label>{{ tr('Explanation') }}<input v-model="notes[b.id]" /></label>
          <div class="idea-chips">
            <button
              v-for="step in bugTransitions[b.status].filter((s) => s !== 'Duplicate')"
              :key="step"
              @click="run(() => session.bugs.transition(actor, b.id, b.revision, step, notes[b.id] ?? ''))"
            >
              {{ step }}
            </button>
          </div>
        </template>
      </div>
    </template>
    <template v-if="page === 'suggestions'">
      <div
        class="admin-box"
        v-for="s in staff ? session.suggestions.manage(actor) : session.suggestions.mine(actor)"
        :key="s.id"
      >
        <h3>{{ s.input.title }} · {{ s.status }}</h3>
        <p>{{ s.input.description }} · {{ s.input.problem }} · {{ s.input.improvement }}</p>
        <template v-if="staff && !disabled">
          <label>{{ tr('Explanation') }}<input v-model="notes[s.id]" /></label>
          <div class="idea-chips">
            <button
              v-for="step in suggestionTransitions[s.status].filter((v) => v !== 'Duplicate')"
              :key="step"
              @click="run(() => session.suggestions.transition(actor, s.id, s.revision, step, notes[s.id] ?? ''))"
            >
              {{ step }}
            </button>
          </div>
        </template>
      </div>
      <div class="admin-box" v-for="s in session.suggestions.published(actor)" :key="s.id">
        <h3>{{ s.input.title }} · {{ s.upvotes }} {{ tr('up ·') }} {{ s.downvotes }} {{ tr('down') }}</h3>
        <p>{{ s.input.description }}</p>
        <div class="idea-chips" v-if="!disabled && s.canVote && !muted">
          <button
            v-for="choice in ['up', 'down'] as const"
            :key="choice"
            :aria-pressed="s.vote === choice"
            @click="run(() => session.suggestions.vote(actor, s.id, s.revision, s.voteRevision, choice))"
          >
            {{ tr('Vote') }} {{ choice }}
          </button>
        </div>
      </div>
    </template>
    <template v-if="page === 'giveaways'">
      <template v-if="staff">
        <div class="admin-box" v-for="g in session.giveaways.manage(actor)" :key="g.id">
          <h3>{{ g.input.title }} · {{ g.status }}</h3>
          <p>{{ g.participantCount }} {{ tr('entries · Winners') }} {{ g.winners.join(', ') || 'pending' }}</p>
          <div v-if="!disabled" class="idea-chips">
            <button v-if="g.canSchedule" @click="run(() => session.giveaways.schedule(actor, g.id, g.revision))">
              {{ tr('Schedule') }}
            </button>
            <button v-if="g.canActivate" @click="run(() => session.giveaways.activate(actor, g.id, g.revision))">
              {{ tr('Activate') }}
            </button>
            <button v-if="g.canEnd" @click="run(() => session.giveaways.end(actor, g.id, g.revision))">
              {{ tr('End') }}
            </button>
            <button v-if="g.canDraw" @click="run(() => session.giveaways.draw(actor, g.id, g.revision))">
              {{ tr('Draw winners') }}
            </button>
            <button v-if="g.canCancel" @click="run(() => session.giveaways.cancel(actor, g.id, g.revision))">
              {{ tr('Cancel') }}
            </button>
          </div>
        </div>
      </template>
      <div class="admin-box" v-for="g in session.giveaways.list(actor)" :key="g.id">
        <h3>{{ g.input.title }} · {{ g.input.prize }}</h3>
        <p>{{ g.status }} · {{ g.announcement }}</p>
        <button
          class="outline"
          v-if="!disabled && (g.canEnter || g.canWithdraw)"
          @click="run(() => session.giveaways[g.entered ? 'withdraw' : 'enter'](actor, g.id, g.entryRevision))"
        >
          {{ g.entered ? 'Withdraw' : 'Enter giveaway' }}
        </button>
      </div>
    </template>
    <template v-if="page === 'updates' && staff">
      <div class="admin-box" v-for="u in session.updates?.manage(actor)" :key="u.id">
        <h3>{{ u.input.title }} · {{ u.status }}</h3>
        <p>{{ u.input.body }}</p>
        <p>
          {{ destinations.find((c) => c.id === u.input.channelId)?.name }} · {{ u.scheduledAt ?? 'No schedule' }}
        </p>
        <div v-if="!disabled" class="idea-chips">
          <button
            v-if="u.status === 'Draft'"
            @click="run(() => session.updates!.review(actor, u.id, u.revision))"
          >
            {{ tr('Review update') }}
          </button>
          <button
            v-if="u.status === 'Reviewed'"
            @click="run(() => session.updates!.schedule(actor, u.id, u.revision, session.cases.minute + minutes))"
          >
            {{ tr('Schedule update') }}
          </button>
          <button
            v-if="u.status === 'Reviewed' || u.due"
            @click="run(() => session.updates!.publish(actor, u.id, u.revision))"
          >
            {{ tr('Simulate publication') }}
          </button>
          <button
            v-if="u.status !== 'Published' && u.status !== 'Cancelled'"
            @click="run(() => session.updates!.cancel(actor, u.id, u.revision))"
          >
            {{ tr('Cancel update') }}
          </button>
        </div>
      </div>
    </template>
  </template>
</template>
