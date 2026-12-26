<template>
  <form
    class="flex items-center gap-1.5 text-sm"
    @submit.prevent="commit"
    @focusout="commit"
  >
    <UInput
      v-model.number="from"
      type="number"
      :min="1"
      :max="count"
      :aria-label="$t('indd_to_epub.files_range_from', { name })"
      :disabled="disabled"
      data-sentry-element="range-from"
      size="sm"
      class="w-20"
    />
    <span v-text="'–'" />
    <UInput
      v-model.number="to"
      type="number"
      :min="1"
      :max="count"
      :aria-label="$t('indd_to_epub.files_range_to', { name })"
      :disabled="disabled"
      data-sentry-element="range-to"
      size="sm"
      class="w-20"
    />
    <span
      v-if="isWrong"
      class="text-xs text-error"
      role="alert"
      v-text="$t('indd_to_epub.files_range_invalid', { n: count })"
    />
    <button
      type="submit"
      class="sr-only"
      tabindex="-1"
      v-text="$t('indd_to_epub.files_range_set')"
    />
  </form>
</template>

<script setup lang="ts">
import type { PageRange } from '~/utils/inddRanges'

const { range, name, count, disabled } = defineProps<{ range: PageRange | null, name: string, count: number, disabled?: boolean }>()
const emit = defineEmits<{ change: [range: PageRange], mistyped: [isWrong: boolean] }>()

const from = ref<number | ''>('')
const to = ref<number | ''>('')
watch(() => range, () => {
  from.value = range?.from ?? ''
  to.value = range?.to ?? ''
}, { immediate: true })

const isGiven = computed(() => from.value !== '' && to.value !== '')
const isValid = computed(() => Number.isInteger(from.value) && Number.isInteger(to.value) && Number(from.value) >= 1 && Number(to.value) <= count && from.value <= to.value)
// One that has no pages yet is told of as that until both are given.
const isWrong = computed(() => (isGiven.value || !!range) && !isValid.value)
watch(isWrong, value => emit('mistyped', value), { immediate: true })

function commit(event: Event) {
  // Both ends are given before the pages are looked at.
  const next = (event as FocusEvent).relatedTarget
  if (next instanceof Node && (event.currentTarget as Node).contains(next)) { return }
  if (disabled || !isGiven.value || !isValid.value || (from.value === range?.from && to.value === range?.to)) { return }
  emit('change', { from: Number(from.value), to: Number(to.value) })
}
</script>
