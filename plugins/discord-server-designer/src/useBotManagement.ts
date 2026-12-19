import { computed, shallowRef, ref, watch, type Ref } from 'vue'
import { botModuleIds, type BotConfig } from '../engine/core/bot.ts'
import { readBotManagement, validateBotDraft, type BotManagement, type ReadyBotManagement } from './bot-management.ts'
import type { Samples } from './administration.ts'
import type { Link, Workspace } from './workspace'

export function useBotManagement(identity: Ref<string>, workspace: Workspace | undefined, link: () => Link | undefined) {
  const saved = shallowRef<BotManagement>()
  const botSamples = shallowRef<Samples>()
  const baseline = shallowRef<ReadyBotManagement>()
  const draft = shallowRef<BotConfig>()
  const loading = ref(false)
  const visible = ref(false)
  let request = 0

  function cancel() {
    baseline.value = undefined
    draft.value = undefined
  }

  function edit(next: BotConfig) {
    if (!baseline.value && saved.value?.state === 'ready') baseline.value = saved.value
    if (!baseline.value) return
    const before = baseline.value.config.modules
    if (botModuleIds.every(id => before[id] === next.modules[id])) cancel()
    else draft.value = next
  }

  async function refresh() {
    const sequence = ++request
    loading.value = true
    let samples: Samples | undefined
    const result = await readBotManagement(workspace, link(), value => { samples = value })
    if (sequence !== request) return
    loading.value = false
    saved.value = result
    botSamples.value = samples
    if (result.state === 'not-enabled') cancel()
    if (result.state !== 'invalid-marker' && (result.state !== 'read-error' || result.optedIn))
      visible.value = result.state !== 'not-enabled'
  }

  watch(identity, (_, __, cleanup) => {
    cleanup(() => { request++ })
    saved.value = undefined
    botSamples.value = undefined
    visible.value = false
    cancel()
    void refresh()
  }, { immediate: true, flush: 'sync' })

  const blocked = computed(() => {
    if (!saved.value) return 'Checking linked settings…'
    if (saved.value.state !== 'not-enabled' && saved.value.state !== 'ready') return saved.value.message
    return ''
  })
  // Saved rules still constrain Onboarding while a dependency blocks simulated actions.
  const switches = computed(() => saved.value?.config?.modules)
  const validation = computed(() => {
    if (!draft.value || !baseline.value) return ''
    if (saved.value?.state !== 'ready') return blocked.value
    if (saved.value.text !== baseline.value.text)
      return 'The module file changed. Your draft is still here. Cancel changes to use the latest settings.'
    const check = validateBotDraft(saved.value, draft.value)
    return check.state === 'ready' ? '' : check.message
  })
  // The baseline is only for comparing edits. Delivery always describes the latest read.
  const original = computed(() => baseline.value?.config)
  return { visible, result: saved, original, botSamples, draft, loading, switches, blocked, validation, edit, cancel, refresh }
}
