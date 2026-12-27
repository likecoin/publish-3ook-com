<template>
  <UAlert
    v-if="isStoppable"
    color="neutral"
    variant="subtle"
    icon="i-heroicons-photo"
    :title="running"
    :actions="[{ label: $t('indd_to_epub.judge_stop'), color: 'neutral', variant: 'outline', icon: 'i-heroicons-stop', onClick: () => emit('stop') }]"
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
  <slot v-else />
</template>

<script setup lang="ts">
import type { JudgeFailure } from '~/utils/inddToEpub'

const { t: $t } = useI18n()
const { upgradeSessionPermissions, isAuthenticating } = useAuth()

/** What a run that shows pages to AI is at, or what ended it that the user has to see to; the slot is for the rest. */
defineProps<{ failure: JudgeFailure | null, isStoppable: boolean, running: string, disabled?: boolean }>()
const emit = defineEmits<{ stop: [], retry: [] }>()

async function upgradeAndRetry() {
  if (await upgradeSessionPermissions()) { emit('retry') }
}
</script>
