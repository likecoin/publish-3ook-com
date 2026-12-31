<template>
  <UAlert
    v-if="count"
    color="neutral"
    variant="subtle"
    icon="i-heroicons-photo"
    :title="$t('indd_to_epub.judge_running')"
    :actions="[{ label: $t('indd_to_epub.judge_stop'), color: 'neutral', variant: 'outline', icon: 'i-heroicons-stop', onClick: stop }]"
  />
  <UAlert
    v-else-if="failure === 'permission'"
    color="warning"
    variant="subtle"
    icon="i-heroicons-lock-closed"
    :title="$t('docx_to_epub.ai_permission')"
    :actions="[{ label: $t('docx_to_epub.ai_permission_action'), color: 'neutral', variant: 'solid', loading: isAuthenticating, disabled, onClick: upgradeAndRetry }]"
  />
  <UAlert
    v-else-if="failure === 'wallet'"
    color="warning"
    variant="subtle"
    icon="i-heroicons-lock-closed"
    :title="$t('docx_to_epub.review_failed_wallet')"
  />
  <UAlert
    v-else-if="pages.length"
    :color="isSkipped || !pending.length ? 'neutral' : 'primary'"
    variant="subtle"
    icon="i-heroicons-photo"
    :title="title"
    :description="description"
    :actions="actions"
    :ui="{ description: 'whitespace-pre-line' }"
  />
</template>

<script setup lang="ts">
import type { PagesOfFiles } from '~/utils/inddFiles'
import { nameFilePages } from '~/utils/inddFiles'
import { PICTURE_PAGES_MAX, picturesMs } from '~/utils/inddToEpub'

const { t: $t } = useI18n()
const { upgradeSessionPermissions, isAuthenticating } = useAuth()

const { pictures, places, disabled } = defineProps<{ pictures: ReturnType<typeof usePictureJudging>, places: PagesOfFiles, disabled?: boolean }>()
const emit = defineEmits<{ judge: [] }>()
const { pages, pending, beyond, unanswered, refused, answered, isSkipped, failure, count, unsettled, skip, stop } = pictures

const isAnyDone = computed(() => !!answered.value || !!refused.value.length)
const title = computed(() => {
  if (failure.value === 'quota') { return $t('docx_to_epub.ai_quota') }
  if (unsettled.value?.error) { return $t('indd_to_epub.judge_failed') }
  if (failure.value === 'unavailable') { return $t('indd_to_epub.judge_unavailable') }
  if (isSkipped.value && !isAnyDone.value) { return $t('indd_to_epub.judge_skipped', { n: pages.value.length }) }
  if (isAnyDone.value) { return $t('indd_to_epub.judge_done', { n: answered.value, total: pages.value.length }) }
  return $t('indd_to_epub.judge_title', { n: pages.value.length })
})
const description = computed(() => [
  !isAnyDone.value && $t('indd_to_epub.judge_consequence'),
  !isAnyDone.value && !isSkipped.value && $t('indd_to_epub.judge_description'),
  !isSkipped.value && !!pending.value.length && $t('indd_to_epub.judge_time', { n: pending.value.length, minutes: Math.ceil(picturesMs(pending.value.length) / 60000) }),
  unanswered.value.length && $t('indd_to_epub.judge_unanswered', { pages: unanswered.value.join($t('docx_to_epub.list_separator')) }),
  refused.value.length && $t('indd_to_epub.judge_refused', { pages: refused.value.join($t('docx_to_epub.list_separator')) }),
  beyond.value.length && $t('indd_to_epub.judge_most', { n: PICTURE_PAGES_MAX, pages: beyond.value.join($t('docx_to_epub.list_separator')) }),
  (isAnyDone.value || isSkipped.value) && $t('indd_to_epub.judge_report'),
].filter(line => !!line).map(line => nameFilePages(line as string, places)).join('\n'))
const actions = computed(() => {
  if (!pending.value.length) { return [] }
  const isStarted = isAnyDone.value || !!unanswered.value.length
  const isSecondary = isStarted || isSkipped.value
  const outline = { color: 'neutral' as const, variant: 'outline' as const, disabled }
  return [
    {
      ...(isSecondary ? outline : { color: 'primary' as const, variant: 'solid' as const, disabled }),
      label: isStarted ? $t('indd_to_epub.judge_rest', { n: pending.value.length }) : $t('indd_to_epub.judge_start'),
      onClick: () => { emit('judge') },
    },
    ...(isSecondary ? [] : [{ ...outline, label: $t('indd_to_epub.judge_skip'), onClick: skip }]),
  ]
})

async function upgradeAndRetry() {
  if (await upgradeSessionPermissions()) { emit('judge') }
}
</script>
