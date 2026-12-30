<script setup lang="ts">
import { useLocale } from './locale'
import CommunityTools from './CommunityTools.vue'
import { downloadJson } from './download'
import { computed, onActivated, onDeactivated, ref, watch } from 'vue'
import { botModuleIds, type BotConfig } from '../engine/core/bot.ts'
import { categories, type Ticket } from '../engine/tickets/index.ts'
import { compareRoleAccess } from '../engine/core/permissions.ts'
import { problem, type Session } from './administration'
import type { Config } from './model'
const tr = useLocale()
const props = defineProps<{
  modules?: BotConfig['modules']; blockedReason?: string
  session: Session; actor: string; staff: boolean; muted: boolean; page: string; revision: number; config: Config
}>()
const emit = defineEmits<{ changed: []; go:[import('./navigation').Module] }>()
const error = ref('')
const category = ref<Ticket['category']>('Support')
const subject = ref('')
const message = ref('')
const reply = ref<Record<number, string>>({})
const reason = ref('')
const explanations = ref<Record<number, string>>({})
const target = ref('')
const minutes = ref(10)
const title = ref('')
const capacity = ref(8)
const startsIn = ref(30)
const question = ref('')
const options = ref('')
const closesIn = ref(30)
const availability = ref('')
const motivation = ref('')
const reportTarget=ref('')
const reportText=ref('')
const notes=ref<Record<number,string>>({})
const appeals=ref<Record<number,string>>({})
const reviews = ref<Record<number, string>>({})
const blocked = computed(() => {
  if (props.page==='Playtesting' && props.session.retired) return 'Playtesting is archived. Existing applications are read-only.'
  if (props.blockedReason) return props.blockedReason
  const id = botModuleIds.find(id => id === props.page.toLowerCase())
  if (id && props.modules?.[id] === false)
    return 'The ' + props.page + ' module is disabled in Bot Management. You can still read records available to this profile.'
  return ''
})
const activeStaff = computed(() => props.staff && !props.muted)
const targets = computed(() => activeStaff.value ? props.session.cases.targets(props.actor) : [])
const requests = computed(() => {
  props.revision
  return props.session.applications.list(props.actor)
})
const eligible = computed(() => !props.staff && !props.session.profiles.find(p => p.id===props.actor)?.enrolled &&
  !requests.value.some(r => r.status==='Approved' || r.status==='Pending'))
const threads = computed(() => {
  props.revision
  return props.session.tickets.list(props.actor).map(t => props.session.tickets.transcript(props.actor,t.id))
})
watch([() => props.page, blocked], () => { error.value = '' })
// KeepAlive retains the forms and their handlers while access is being checked.
let active = false
onActivated(() => { active = true })
onDeactivated(() => { active = false })
function run(action: () => void) {
  if (!active || blocked.value) return
  error.value = ''
  try { action(); emit('changed') } catch (e) { error.value = problem(e) }
}
function exportTicket(id: number) {
  if (!active || props.page !== 'Tickets') return
  const ticket = props.session.tickets.transcript(props.actor, id)
  downloadJson('ticket-' + id + '.json', JSON.stringify({ offline: true, ticket }, null, 2) + '\n')
}
function open() {
  run(() => {
    props.session.tickets.open(props.actor, { category: category.value, subject: subject.value, message: message.value })
    subject.value = message.value = ''
  })
}
function answer(id: number, type: 'reply' | 'close') {
  run(() => {
    props.session.tickets.act(props.actor, id, { type, message: reply.value[id] ?? '' })
    delete reply.value[id]
  })
}
function issue(timeout: boolean) {
  run(() => {
    props.session.cases.issue(props.actor, target.value, timeout ? { type: 'timeout', minutes: minutes.value, reason: reason.value }
      : { type: 'warning', reason: reason.value })
    reason.value = ''
  })
}
function schedule() {
  run(() => {
    props.session.activities.schedule(props.actor, { title: title.value, capacity: capacity.value, startsIn: startsIn.value })
    title.value = ''
  })
}
function ask() {
  run(() => {
    props.session.activities.ask(props.actor, { question: question.value, options: options.value.trim().split('\n'), closesIn: closesIn.value })
    question.value = options.value = ''
  })
}
function submit() {
  run(() => {
    props.session.applications.submit(props.actor, { availability: availability.value, motivation: motivation.value })
    availability.value = motivation.value = ''
  })
}
function review(id: number, status: 'Approved' | 'Declined') {
  run(() => props.session.applications.review(props.actor, id, { status, reason: reviews.value[id] ?? '' }))
}
function impact(member: string) {
  const role = props.config.roles.find(r => r.id===props.session.testerRoleId)
  if (!role) return 'No tester role configured.'
  const result = compareRoleAccess(props.config, props.session.current(), member, role.id, props.session.threads)
  return role.name + ' · ' + result.changes.length + ' hypothetical permission changes · ' + result.assignment.reason
}
</script>
<template>
  <p v-if="blocked" role="status" class="admin-box">{{ blocked }}</p>
  <p v-if="error" role="alert" class="warn">{{ error }}</p>
  <p v-if="muted" class="warn">{{ tr('Timed out. Switch to a staff profile to review the case or advance time.') }}</p>
  <CommunityTools v-if="page==='Community tools' && !blocked" :session="session" :actor="actor" :staff="activeStaff" :muted="muted" :revision="revision" :config="config" @run="run" @go="emit('go',$event)" />
  <template v-if="page==='Tickets'">
    <div v-if="!blocked && !muted" class="admin-box">
      <div class="admin-grid">
        <label>{{ tr('Category') }}<select v-model="category"><option v-for="c in categories" :key="c">{{ c }}</option></select></label>
        <label>{{ tr('Subject') }}<input v-model="subject" maxlength="100"></label>
      </div>
      <label>{{ tr('Request') }}<textarea v-model="message" maxlength="1500" /></label>
      <button class="primary" @click="open">{{ tr('Open ticket') }}</button>
    </div>
    <p v-if="!threads.length">{{ tr('No tickets visible to') }} {{ actor }}.</p>
    <div v-for="t in threads" :key="t.id" class="admin-box">
      <h3>#{{ t.id }} · {{ t.subject }}</h3>
      <small>{{ t.category }} · {{ t.requester }} · {{ t.closed?'Closed':t.assigned ?? 'Unassigned' }}</small>
      <div v-for="(entry,i) in t.history" :key="i" class="admin-message"><small>{{ entry.actor }} · {{ entry.type }}</small>
        <div v-if="'message' in entry">{{ entry.message }}</div>
      </div>
      <button class="outline" @click="exportTicket(t.id)">{{ tr('Export transcript') }}</button>
      <template v-if="!blocked && activeStaff && actor!==t.requester">
        <button v-if="t.closed" class="outline" @click="run(()=>session.tickets.act(actor,t.id,{type:'reopen'}))">{{ tr('Reopen ticket') }}</button>
        <button v-else-if="!t.assigned" class="outline" @click="run(()=>session.tickets.act(actor,t.id,{type:'claim'}))">{{ tr('Claim ticket') }}</button>
        <button v-else-if="t.assigned===actor" @click="run(()=>session.tickets.act(actor,t.id,{type:'release'}))">{{ tr('Release ticket') }}</button>
      </template>
      <template v-if="!blocked && !muted && !t.closed && (t.requester===actor || t.assigned===actor)">
        <label>{{ tr('Reply or closing reason') }}<textarea v-model="reply[t.id]" maxlength="1500" /></label>
        <div class="line"><button class="primary" @click="answer(t.id,'reply')">{{ tr('Reply') }}</button>
          <button v-if="actor===t.assigned" class="outline" @click="answer(t.id,'close')">{{ tr('Close ticket') }}</button></div>
      </template>
    </div>
  </template>
  <template v-else-if="page==='Moderation'">
    <div v-if="!blocked && !muted" class="admin-box">
      <label>{{ tr('Report a member') }}<select v-model="reportTarget"><option value="">{{ tr('Choose profile') }}</option>
        <option v-for="member in session.cases.reportTargets(actor)" :key="member">{{member}}</option>
      </select></label>
      <label>{{ tr('What happened?') }}<textarea v-model="reportText" maxlength="500"/></label>
      <button class="outline" @click="run(()=>{session.cases.report(actor,reportTarget,reportText);reportText=''})">{{ tr('Submit report') }}</button>
    </div>
    <div v-for="d in session.cases.ownDecisions(actor)" :key="d.id" class="admin-box">
      <h3>{{ tr('My decision #') }}{{d.id}} · {{d.status}}</h3><p>{{d.reason}}</p>
      <template v-if="!blocked && d.status==='active' && !d.appeal">
        <label>{{ tr('Appeal reason') }}<input v-model="appeals[d.id]" maxlength="500"/></label>
        <button class="outline" @click="run(()=>session.cases.appeal(actor,d.id,appeals[d.id]??''))">{{ tr('Appeal decision') }}</button>
      </template>
    </div>
    <template v-if="activeStaff">
      <div v-if="!blocked" class="admin-box">
        <div class="admin-grid">
          <label>{{ tr('Member') }}<select v-model="target"><option value="">{{ tr('Choose member') }}</option><option v-for="id in targets" :key="id">{{ id }}</option></select></label>
          <label>{{ tr('Timeout duration (minutes)') }}<input type="number" v-model.number="minutes" min="1" max="1440"></label>
        </div>
        <label>{{ tr('Case reason') }}<input v-model="reason" maxlength="500"></label>
        <div class="line admin-actions">
          <button class="outline" @click="issue(false)">{{ tr('Issue warning') }}</button>
          <button class="primary" @click="issue(true)">{{ tr('Start timeout') }}</button>
        </div>
      </div>
      <div v-for="c in session.cases.history(actor)" :key="c.id" class="admin-box">
        <h3>#{{ c.id }} · {{ c.target }} · {{ c.type }} · {{ c.status }}</h3>
        <p>{{ c.actor }} · {{ c.at }} {{ tr('min') }}{{ c.expires ? ' until '+c.expires+' min' : '' }} · {{ c.reason }}</p>
        <p v-if="c.report">{{ tr('Report from') }} {{c.report.actor}} · {{c.report.reason}}</p>
        <p v-for="(note,i) in c.report?.notes" :key="i">{{note.actor}} · {{note.reason}}</p>
        <p v-if="c.appeal">{{ tr('Appeal ·') }} {{c.appeal.reason}} {{c.appeal.outcome?.type}}</p>
        <button v-if="!blocked && c.status==='open'" class="outline" @click="run(()=>session.cases.claim(actor,c.id))">{{ tr('Claim report') }}</button>
        <template v-if="!blocked && (c.status==='appealed' || c.type==='report' && c.assignee===actor)">
          <label>{{ tr('Note or explanation') }}<input v-model="notes[c.id]" maxlength="500"/></label>
          <div class="line admin-actions" v-if="c.status==='appealed'">
            <button v-for="type in (['upheld','overturned'] as const)" :key="type" class="outline" @click="run(()=>session.cases.reviewAppeal(actor,c.id,{type,reason:notes[c.id]??''}))">{{type}}</button>
          </div>
          <div class="line admin-actions" v-else>
            <button class="outline" @click="run(()=>{session.cases.investigate(actor,c.id,notes[c.id]??'');notes[c.id]=''})">{{ tr('Add staff note') }}</button>
            <button class="outline" @click="run(()=>session.cases.resolve(actor,c.id,{type:'warning',reason:notes[c.id]??''}))">{{ tr('Resolve with warning') }}</button>
            <button class="outline" @click="run(()=>session.cases.resolve(actor,c.id,{type:'timeout',minutes,reason:notes[c.id]??''}))">{{ tr('Resolve with timeout') }}</button>
            <button class="outline" @click="run(()=>session.cases.resolve(actor,c.id,{type:'dismissal',reason:notes[c.id]??''}))">{{ tr('Dismiss report') }}</button>
          </div>
        </template>
        <p v-if="c.reversal">{{ tr('Revoked by') }} {{ c.reversal.actor }} · {{ c.reversal.reason }}</p>
        <template v-if="!blocked && c.status==='active'">
          <label>{{ tr('Revocation reason') }}<input v-model="explanations[c.id]" maxlength="500"></label>
          <button class="outline" @click="run(()=>session.cases.revoke(actor,c.id,explanations[c.id] ?? ''))">{{ tr('Revoke') }}</button>
        </template>
      </div>
    </template>
  </template>
  <template v-else-if="page==='Events'">
    <div v-if="!blocked && activeStaff" class="admin-box">
      <label>{{ tr('Event title') }}<input v-model="title" maxlength="100"></label>
      <div class="admin-grid">
        <label>{{ tr('Capacity') }}<input type="number" v-model.number="capacity" min="1" max="500"></label>
        <label>{{ tr('Starts in (minutes)') }}<input type="number" v-model.number="startsIn" min="1" max="1440"></label>
      </div>
      <button class="primary" @click="schedule">{{ tr('Schedule event') }}</button>
    </div>
    <div v-for="event in session.activities.events(actor)" :key="event.id" class="admin-box">
      <h3>{{ event.title }} · {{ event.status }}</h3>
      <p>{{ tr('Start at') }} {{ event.startsAt }} {{ tr('min ·') }} {{ event.attending }}/{{ event.capacity }} {{ tr('going ·') }} {{ event.waiting }} {{ tr('waiting ·') }} {{ event.place }}</p>
      <p v-if="event.roster?.length">{{ tr('Queue ·') }} {{ event.roster.join(', ') }}</p>
      <div v-if="!blocked && !muted && event.status==='Upcoming'" class="line admin-actions">
        <button v-if="event.place" class="outline" @click="run(()=>session.activities.leave(actor,event.id))">{{ tr('Leave event') }}</button>
        <button v-else class="primary" @click="run(()=>session.activities.register(actor,event.id))">{{ tr('Register') }}</button>
        <button v-if="staff" @click="run(()=>session.activities.cancel(actor,event.id))">{{ tr('Cancel event') }}</button>
      </div>
    </div>
  </template>
  <template v-else-if="page==='Polls'">
    <div v-if="!blocked && activeStaff" class="admin-box">
      <label>{{ tr('Question') }}<input v-model="question" maxlength="160"></label>
      <label>{{ tr('Options (one per line)') }}<textarea v-model="options"/></label>
      <label>{{ tr('Closes in (minutes)') }}<input type="number" v-model.number="closesIn" min="1" max="1440"></label>
      <button class="primary" @click="ask">{{ tr('Create poll') }}</button>
    </div>
    <div v-for="poll in session.activities.polls(actor)" :key="poll.id" class="admin-box">
      <h3>{{ poll.question }}</h3>
      <small>{{ poll.closed?'Closed':'Closes at '+poll.closesAt+' min' }} {{ tr('· Votes') }} {{ poll.total }}</small>
      <button v-for="(o,i) in poll.options" :key="i" :class="poll.selected===i?'primary':'outline'"
        :aria-pressed="poll.selected===i" :disabled="!!blocked || muted || poll.closed" @click="run(()=>session.activities.vote(actor,poll.id,i))">
        {{ o.label }} · {{ o.count }}<span aria-hidden="true">{{ poll.total ? Math.round(o.count * 100 / poll.total) : 0 }}%</span>
      </button>
      <div v-if="!blocked && !poll.closed && !muted" class="line admin-actions">
        <button v-if="poll.selected!==null" @click="run(()=>session.activities.vote(actor,poll.id,null))">{{ tr('Remove vote') }}</button>
        <button v-if="staff" @click="run(()=>session.activities.close(actor,poll.id))">{{ tr('Close poll') }}</button>
      </div>
    </div>
  </template>
  <template v-else-if="page==='Playtesting'">
    <p>{{ tr('Review decisions never assign a role. Use Permissions to preview changes.') }}</p>
    <div v-if="!blocked && eligible && !muted" class="admin-box">
      <label>{{ tr('Availability') }}<input v-model="availability" maxlength="120"></label>
      <label>Motivation<textarea v-model="motivation" maxlength="1000"/></label>
      <button class="primary" @click="submit">{{ tr('Apply to playtest') }}</button>
    </div>
    <p v-else-if="!blocked && !requests.length">{{ tr('Choose a member without staff or tester access to apply.') }}</p>
    <div v-for="r in requests" :key="r.id" class="admin-box">
      <h3>{{ r.applicant }} · {{ r.status }}</h3>
      <p>{{ r.availability }}</p><div class="admin-message">{{ r.motivation }}</div>
      <p v-if="r.reason">{{ r.reviewer }} · {{ r.reason }}</p>
      <template v-if="activeStaff">
        <small>{{ impact(r.applicant) }}</small>
        <template v-if="!blocked && r.status==='Pending'">
          <label>{{ tr('Decision reason') }}<input v-model="reviews[r.id]" maxlength="500"></label>
          <div class="line"><button class="primary" @click="review(r.id,'Approved')">{{ tr('Approve') }}</button>
            <button class="outline" @click="review(r.id,'Declined')">{{ tr('Decline') }}</button></div>
        </template>
      </template>
      <button v-else-if="!blocked && !muted && r.status==='Pending'" @click="run(()=>session.applications.withdraw(actor,r.id))">{{ tr('Withdraw') }}</button>
    </div>
  </template>
</template>
