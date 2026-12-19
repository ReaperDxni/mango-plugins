import { computed, shallowRef, ref, watch, type Ref } from 'vue'
import { botModuleIds, type BotConfig } from '../engine/core/bot.ts'
import { readBotManagement, validateBotDraft, type BotManagement, type ReadyBotManagement } from './bot-management.ts'
import { destination, problem, readAdministrationSamples, type Samples } from './administration.ts'
import type { Link, Workspace } from './workspace'

type SaveBot = (link: Link, value: string, expected: string, current: () => boolean) => Promise<void>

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
  const saveStatus = ref('')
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
    saveError.value = saveStatus.value = ''
  }

  function edit(next: BotConfig) {
    if (saving.value || loading.value || saved.value?.state !== 'ready') return
    baseline.value ??= saved.value
    saveError.value = saveStatus.value = ''
    const before = baseline.value.config.modules
    if (botModuleIds.every(id => before[id] === next.modules[id])) cancel()
    else draft.value = snapshotConfig(next)
  }

  async function load(sequence: number) {
    let roster: Samples | undefined
    const target = link()
    const result = await readBotManagement(workspace, target, value => { roster = value })
    if (sequence !== request) return
    if (scope() !== project) return reset()
    saved.value = result.state === 'ready'
      ? Object.freeze({ ...result, config: snapshotConfig(result.config) })
      : result
    // An opt-out stops bot reads. The mounted exercise still needs current Administration roles.
    if (result.state === 'not-enabled') {
      withdrawn.value ||= visible.value
      visible.value = false
      samples.value = undefined
      const prefix = destination(workspace, target)
      if (withdrawn.value && workspace && prefix !== undefined) {
        try { roster = await readAdministrationSamples(workspace, prefix) }
        catch { /* Leave staff actions blocked until the next successful check. */ }
        if (sequence !== request) return
        if (scope() !== project) return reset()
      }
    } else if (result.state !== 'invalid-marker' && (result.state !== 'read-error' || result.optedIn)) {
      withdrawn.value = false
      visible.value = true
    }
    samples.value = roster
    return result
  }

  async function refresh(background = false) {
    // Writes can trigger file events. The save performs its own final refresh.
    if (saving.value || workspace?.active === false) return
    const sequence = ++request
    loading.value = true
    const previous = saved.value
    const result = await load(sequence)
    if (sequence !== request) return
    loading.value = false
    // A delayed workspace notification after our write must not erase the confirmation.
    if (result?.state !== 'ready' || previous?.state !== 'ready' || result.text !== previous.text)
      saveStatus.value = ''
    if (!background) saveError.value = ''
  }

  function reset() {
    project = scope()
    saved.value = undefined
    samples.value = undefined
    withdrawn.value = false
    visible.value = saving.value = loading.value = false
    cancel()
    if (workspace?.active !== false) void refresh()
  }
  watch(scope, (_, __, cleanup) => {
    cleanup(() => { request++ })
    reset()
  }, { immediate: true, flush: 'sync' })

  const verifying = computed(() => saving.value || (withdrawn.value && loading.value))
  const botSamples = computed(() => verifying.value ? undefined : samples.value)
  const blocked = computed(() => {
    if (verifying.value) return 'Checking project permissions…'
    if (withdrawn.value && !samples.value)
      return 'Cannot verify Administration access. Check discord-designer.json and the permission profiles.'
    if (!saved.value) return 'Checking linked settings…'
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
    saveError.value = saveStatus.value = ''
    let failure = ''
    try {
      await saveBot(snapshot, next.text, baseline.value.text, current)
    } catch (error) {
      failure = problem(error)
    }
    if (sequence !== request) return
    if (!current()) return reset()
    const result = await load(sequence)
    if (!current()) return
    saving.value = false
    if (failure || result?.state !== 'ready' || result.text !== next.text) {
      saveError.value = failure || 'Could not verify the saved settings. Check the file and reload.'
      return
    }
    cancel()
    saveStatus.value = 'Saved and verified ' + result.path + '.'
  }

  // The baseline is only for comparing edits. Delivery always describes the latest read.
  const original = computed(() => baseline.value?.config)
  return {
    visible, result: saved, original, botSamples, draft, loading, switches, blocked, validation,
    saving, saveError, saveStatus, save, edit, cancel, refresh,
  }
}
