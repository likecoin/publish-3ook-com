<template>
  <UAlert
    color="error"
    variant="subtle"
    icon="i-heroicons-x-circle"
    :title="$t(`indd_failure.${failure.reason}_title`)"
    :actions="actions"
    role="alert"
  >
    <template #description>
      <div class="flex flex-col gap-1">
        <p v-text="$t(`indd_failure.${adviceKey}`)" />
        <p v-text="$t(`indd_failure.${recordKey}`)" />
        <p>
          {{ $t('indd_failure.id_label') }}
          <span
            class="font-mono font-semibold select-all"
            v-text="failure.id"
          />
        </p>
      </div>
    </template>
  </UAlert>
</template>

<script setup lang="ts">
import type { InddFailure } from '~/composables/useInddFailure'

const { failure, canUseIdml } = defineProps<{
  failure: InddFailure
  /** Whether an IDML is what the user came for. */
  canUseIdml?: boolean
}>()

const { t: $t } = useI18n()

const adviceKey = computed(() => {
  const { reason, step } = failure
  if (reason === 'newer' && canUseIdml) { return 'newer_idml' }
  // Going back to the files would lose the titles already looked through.
  return reason === 'other' && step === 'build' ? 'other_build' : reason
})

const recordKey = computed(() => {
  if (failure.isRecorded === undefined) { return 'recording' }
  return failure.isRecorded ? 'recorded' : 'not_recorded'
})

const actions = computed(() => [{
  label: $t('errors.contact_support'),
  color: 'neutral' as const,
  variant: 'outline' as const,
  icon: 'i-heroicons-chat-bubble-left-right',
  onClick: contact,
}])

function contact() {
  const text = $t('indd_failure.support_message', { id: failure.id })
  const message = failure.isRecorded ? text : `${text}\n${failure.details}`
  if (window.Intercom) { window.Intercom('showNewMessage', message) }
  else { window.location.href = `mailto:publish@3ook.com?subject=${encodeURIComponent(failure.id)}&body=${encodeURIComponent(message)}` }
}
</script>
