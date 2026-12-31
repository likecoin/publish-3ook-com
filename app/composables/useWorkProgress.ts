import { createPace } from '~/utils/workPace'

export interface WorkCount { done: number, total: number }

/** What the page is waiting for. `text` alone says that it is busy; `show` tells how much is done too. */
export function useWorkProgress() {
  const shown = shallowRef<{ text: string, count: WorkCount | null }>({ text: '', count: null })
  const pace = createPace()
  const clock = useClock(() => !!shown.value.text)

  /** Each kind of work, as told by its text, has a pace of its own. */
  function show(text: string, count: WorkCount | null = null) {
    if (text !== shown.value.text) { pace.reset() }
    if (count) { pace.tell(count.done) }
    shown.value = { text, count }
  }
  const text = computed({ get: () => shown.value.text, set: value => show(value) })
  const count = computed(() => shown.value.count)
  const msLeft = computed(() => (clock.seconds.value >= 0 && count.value ? pace.left(count.value.total) : null))
  return { text, count, show, seconds: clock.seconds, msLeft }
}

/** Counts the seconds for as long as something goes on. */
export function useClock(isOn: () => boolean) {
  const seconds = ref(0)
  let timer: ReturnType<typeof setInterval> | undefined
  const stop = () => { clearInterval(timer) }
  watch(isOn, (on) => {
    stop()
    if (!on) { return }
    const from = performance.now()
    seconds.value = 0
    timer = setInterval(() => { seconds.value = Math.round((performance.now() - from) / 1000) }, 1000)
  }, { flush: 'sync', immediate: true })
  onScopeDispose(stop)
  return { seconds }
}
