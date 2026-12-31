<template>
  <!-- Below the card and as wide, and in sight wherever the page is scrolled to. -->
  <div
    v-if="kind"
    class="sticky bottom-3 z-10 w-full max-w-5xl mx-auto rounded-lg bg-default ring ring-accented shadow-lg p-4 flex flex-col gap-2"
    data-testid="indd-progress"
  >
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <p class="flex items-center gap-2 min-w-0 text-sm font-medium">
        <UIcon
          :name="kind === 'notice' ? 'i-heroicons-exclamation-triangle' : 'i-heroicons-arrow-path'"
          :class="['size-5 shrink-0', kind === 'notice' ? 'text-warning' : 'text-primary motion-safe:animate-spin']"
        />
        <span
          class="min-w-0 break-words"
          v-text="title"
        />
      </p>
      <div class="flex gap-2 ml-auto">
        <template v-if="kind === 'notice'">
          <UButton
            size="sm"
            :label="$t('indd_to_epub.judge_retry')"
            :loading="isAuthenticating"
            @click="emit('retry')"
          />
          <UButton
            size="sm"
            color="neutral"
            variant="outline"
            :label="$t('indd_to_epub.judge_go_on')"
            :disabled="isAuthenticating"
            @click="emit('skip')"
          />
        </template>
        <UButton
          v-else-if="kind === 'behind' || isCancellable"
          size="sm"
          color="neutral"
          variant="outline"
          :label="$t(kind === 'behind' ? 'indd_to_epub.judge_stop' : 'common.cancel')"
          :disabled="isCancelling"
          @click="kind === 'behind' ? pictures.stop() : emit('cancel')"
        />
      </div>
    </div>
    <UProgress
      v-if="count"
      :model-value="count.done"
      :max="count.total"
      size="sm"
      :get-value-label="() => amount"
      :aria-label="title"
    />
    <p
      v-if="details"
      class="text-xs text-muted tabular-nums"
      v-text="details"
    />
    <!-- Told of when one kind of work gives way to another, and not for each page. -->
    <p
      class="sr-only"
      role="status"
      v-text="title"
    />
  </div>
</template>

<script setup lang="ts">
import type { useWorkProgress } from '~/composables/useWorkProgress'

const { t: $t } = useI18n()

/** After this long, whoever stopped it is told what it still waits for. */
const CANCEL_WAIT_S = 3

const { work, pictures, notice, isCancellable, isCancelling } = defineProps<{
  work: ReturnType<typeof useWorkProgress>
  pictures: ReturnType<typeof usePictureJudging>
  /** Why AI has not looked at all the pictures, for whoever makes the book to say how to go on. */
  notice?: string
  isCancellable?: boolean
  isCancelling?: boolean
  isAuthenticating?: boolean
}>()
const emit = defineEmits<{ cancel: [], retry: [], skip: [] }>()

const { seconds: cancelSeconds } = useClock(() => !!isCancelling)

const kind = computed(() => {
  if (work.text.value) { return 'busy' }
  if (notice) { return 'notice' }
  return pictures.count.value ? 'behind' : null
})
const current = computed(() => (kind.value === 'behind' ? pictures.work : work))
const count = computed(() => (kind.value === 'notice' || isCancelling ? null : current.value.count.value))
const title = computed(() => {
  if (kind.value === 'notice') { return notice! }
  if (kind.value === 'behind') { return $t('indd_to_epub.judge_behind') }
  if (isCancelling) { return $t(cancelSeconds.value < CANCEL_WAIT_S ? 'indd_to_epub.cancelling' : 'indd_to_epub.cancelling_page') }
  return work.text.value
})

const amount = computed(() => (count.value ? $t('indd_to_epub.progress_amount', { ...count.value }) : ''))
const elapsed = computed(() => {
  const seconds = current.value.seconds.value
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
})
const left = computed(() => {
  // Those of the pictures are known best by the one that counts them.
  const ms = pictures.count.value && (kind.value === 'behind' || work.count.value === pictures.count.value) ? pictures.work.msLeft.value : work.msLeft.value
  if (!count.value || ms === null) { return '' }
  return ms <= 30 * 1000 ? $t('indd_to_epub.time_left_short') : $t('indd_to_epub.time_left', { n: Math.ceil(ms / 60000) })
})
const details = computed(() => {
  if (kind.value === 'notice' || !kind.value) { return '' }
  return [
    amount.value,
    left.value,
    $t('indd_to_epub.time_spent', { time: elapsed.value }),
    kind.value === 'behind' ? $t('indd_to_epub.judge_behind_hint') : $t('indd_to_epub.keep_open'),
  ].filter(Boolean).join(' · ')
})
</script>
