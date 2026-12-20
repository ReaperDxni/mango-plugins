import { computed, shallowRef, ref, watch, type Ref } from 'vue'
import { botModuleIds, type BotConfig } from '../engine/core/bot.ts'
import { readBotManagement, UnverifiedBotWrite, validateBotDraft, type BotManagement, type ReadyBotManagement } from './bot-management.ts'
import { destination, problem, readAdministrationSamples, type Samples } from './administration.ts'
import type { Link, Workspace } from './workspace'

type SaveBot = (link: Link, value: string, expected: string, current: () => boolean) => Promise<void>
type BotWrite = Pick<ReadyBotManagement, 'path' | 'text'>

function snapshotConfig(config: BotConfig) {
  return Object.freeze({ ...config, modules: Object.freeze({ ...config.modules }) })
}

// The review belongs to one open view. Even returning to the same values requires a fresh review.
export function useBotReview(props: {
  result?: BotManagement; draft?: BotConfig; validation?: string; loading: boolean; saving?: boolean
}) {
  const proposal = computed(() => {
    if (!props.draft || props.result?.state !== 'ready' || props.validation || props.loading || props.saving) return
    const next = validateBotDraft(props.result, props.draft)
    if (next.state !== 'ready') return
    return Object.freeze({ path: next.path, expected: props.result.text, value: next.text })
  })
  const reviewed = shallowRef<typeof proposal.value>()
  watch(proposal, () => { reviewed.value = undefined }, { flush: 'sync' })
  function review() { reviewed.value = proposal.value }
  function confirm() {
    if (!reviewed.value || reviewed.value !== proposal.value) return false
    reviewed.value = undefined
    return true
  }
  return { reviewed, review, confirm }
}

export function useBotManagement(
  identity: Ref<string>, workspace: Workspace | undefined, link: () => Link | undefined, saveBot?: SaveBot,
) {
  const saved = shallowRef<BotManagement>()
  const samples = shallowRef<Samples>()
  const withdrawn = ref(false)
  const baseline = shallowRef<ReadyBotManagement>()
  const draft = shallowRef<BotConfig>()
  const loading = ref(false)
  const visible = ref(false)
  const saving = ref(false)
  const saveError = ref('')
  let pendingReload: BotWrite | undefined
  // A later marker check describes access, not whether the reviewed bytes reached disk.
  const verified = shallowRef<BotWrite>()
  const saveStatus = computed(() => verified.value ? 'Saved and verified ' + verified.value.path + '.' : '')
  // Both cases require a file check if access is withdrawn while the draft is pending.
  const writeIssue = ref<'unverified' | 'reload-failed'>()
  const uncertain = computed(() => !!writeIssue.value)

  function clearFeedback() {
    verified.value = undefined
    saveError.value = ''
    writeIssue.value = undefined
  }
  let request = 0
  function scope() {
    const active = link()
    return JSON.stringify([identity.value, workspace?.active, workspace?.root, active?.root, active?.path, active?.legacy])
  }
  let project: string

  function cancel() {
    if (saving.value) return
    baseline.value = undefined
    draft.value = undefined
    clearFeedback()
  }

  function edit(next: BotConfig) {
    if (saving.value || loading.value || saved.value?.state !== 'ready') return
    baseline.value ??= saved.value
    clearFeedback()
    const before = baseline.value.config.modules
    if (botModuleIds.every(id => before[id] === next.modules[id])) cancel()
    else draft.value = snapshotConfig(next)
  }

  async function load(sequence: number) {
    let roster: Samples | undefined
    const target = link()
    const result = await readBotManagement(workspace, target, value => { roster = value }, () => {
      // A project previously using plain Administration just opted in.
      if (sequence === request && saved.value?.state === 'not-enabled' && !withdrawn.value)
        saved.value = undefined
    })
    if (sequence !== request) return
    if (scope() !== project) return reset()
    if (result.state === 'not-enabled') withdrawn.value ||= visible.value
    saved.value = result.state === 'ready'
      ? Object.freeze({ ...result, config: snapshotConfig(result.config) })
      : result
    // An opt-out stops bot reads. The mounted exercise still needs current Administration roles.
    if (result.state === 'not-enabled') {
      visible.value = false
      samples.value = undefined
      const prefix = destination(workspace, target)
      if (withdrawn.value && workspace && prefix !== undefined) {
        try { roster = await readAdministrationSamples(workspace, prefix) }
        catch { /* Leave staff actions blocked until the next successful check. */ }
        if (sequence !== request) return
        if (scope() !== project) return reset()
      }
    } else if (result.state !== 'invalid-marker' && (result.state !== 'read-error' || (result.optedIn && !withdrawn.value))) {
      withdrawn.value = false
      visible.value = true
    }
    samples.value = roster
    return result
  }

  async function refresh(background = false) {
    // The writer always starts a fresh read. Later notifications supersede that
    // read and take responsibility for finishing the same save.
    if ((saving.value && !pendingReload) || workspace?.active === false) return
    const sequence = ++request
    loading.value = true
    const result = await load(sequence)
    if (sequence !== request || !result) return
    loading.value = false
    if (pendingReload) return finishSave(result, pendingReload)
    // A delayed workspace notification after our write must not erase the confirmation.
    if (result.state === 'ready') {
      if (result.text !== verified.value?.text) verified.value = undefined
      if (writeIssue.value === 'reload-failed') clearFeedback()
    } else if (result.state === 'missing-config' || result.state === 'invalid-config') {
      verified.value = undefined
    }
    if (!background && !uncertain.value) saveError.value = ''
  }

  function reset() {
    project = scope()
    pendingReload = undefined
    samples.value = undefined
    loading.value = workspace?.active !== false
    saved.value = undefined
    withdrawn.value = false
    visible.value = saving.value = false
    cancel()
    if (workspace?.active !== false) void refresh()
  }
  watch(scope, (_, __, cleanup) => {
    cleanup(() => { request++ })
    reset()
  }, { immediate: true, flush: 'sync' })

  // Marker discovery alone must not interrupt an unrelated Administration exercise.
  const checking = computed(() => saving.value || (loading.value && destination(workspace, link()) !== undefined &&
    (withdrawn.value || saved.value?.state !== 'not-enabled')))
  const botSamples = computed(() => checking.value ? undefined : samples.value)
  const blocked = computed(() => {
    if (checking.value) return 'Checking permissions and modules…'
    if (withdrawn.value && !samples.value)
      return 'Cannot verify Administration access. Check discord-designer.json and the permission profiles.'
    if (!saved.value) return workspace?.active === false ? 'This project is inactive.' : ''
    if (saved.value.state !== 'not-enabled' && saved.value.state !== 'ready') return saved.value.message
    return ''
  })
  // Saved rules still constrain Onboarding while a dependency blocks simulated actions.
  const switches = computed(() => saved.value?.config?.modules)
  const validation = computed(() => {
    if (!draft.value || !baseline.value) return ''
    if (saved.value?.state !== 'ready') return blocked.value
    if (saved.value.text !== baseline.value.text || saved.value.path !== baseline.value.path)
      return 'The module file changed. Your draft is still here. Cancel changes to use the latest settings.'
    const check = validateBotDraft(saved.value, draft.value)
    return check.state === 'ready' ? '' : check.message
  })

  async function save() {
    if (loading.value || saving.value || validation.value || !draft.value || !baseline.value ||
      saved.value?.state !== 'ready') return
    if (scope() !== project) return reset()
    const target = link()
    if (!target || !saveBot) {
      saveError.value = 'Saving is unavailable. Reopen this linked project in Mango.'
      return
    }
    const next = validateBotDraft(saved.value, draft.value)
    if (next.state !== 'ready') return
    const snapshot = Object.freeze({ ...target })
    const sequence = ++request
    const current = () => saving.value && sequence === request && scope() === project
    saving.value = true
    clearFeedback()
    try {
      await saveBot(snapshot, next.text, baseline.value.text, current)
    } catch (error) {
      if (sequence !== request) return
      if (error instanceof UnverifiedBotWrite) writeIssue.value = 'unverified'
      saveError.value = problem(error)
    }
    if (sequence !== request) return
    if (!current()) return reset()
    pendingReload = { path: next.path, text: next.text }
    await refresh(true)
  }

  function finishSave(result: BotManagement, next: BotWrite) {
    pendingReload = undefined
    saving.value = false
    if (saveError.value) return
    // A withdrawn opt-in prevents further reads but does not contradict a verified write.
    // Keep the original baseline for every failed reload so a replacement cannot be overwritten.
    if (result.state !== 'ready' && result.state !== 'not-enabled') {
      writeIssue.value = 'reload-failed'
      saveError.value = 'The Designer could not reload the settings after verification. Check config/bot.json and the Git diff.'
      return
    }
    if (result.state === 'ready' && result.text !== next.text) {
      saveError.value = 'The file changed after verification. Check config/bot.json before retrying.'
      return
    }
    cancel()
    verified.value = next
  }

  // The baseline is only for comparing edits. Delivery always describes the latest read.
  const original = computed(() => baseline.value?.config)
  return {
    visible, result: saved, original, botSamples, draft, loading, checking, switches, blocked, validation,
    saving, saveError, saveStatus, uncertain, save, edit, cancel, refresh,
  }
}
