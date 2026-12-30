import { inject, provide, ref, watch, type InjectionKey } from 'vue'
import type { Storage } from './projects'
import { german } from './german'
type Translate = (label: string) => string
const translate: InjectionKey<Translate> = Symbol('designer-language')
export function chooseLanguage(store: Storage) {
  const locale = ref(navigator.language?.toLowerCase().startsWith('de') ? 'de' : 'en')
  try {
    const saved = store.recent('language')
    if (saved === 'de' || saved === 'en') locale.value = saved
  } catch {}
  const tr: Translate = (label) =>
    locale.value === 'de' && Object.hasOwn(german, label) ? german[label]! : label
  provide(translate, tr)
  const warning = ref(false)
  watch(locale, (value) => {
    try {
      store.remember(value, 'language')
      warning.value = false
    } catch {
      warning.value = true
    }
  })
  return { locale, tr, warning }
}
export const useLocale = () => inject(translate, (value: string) => value)
