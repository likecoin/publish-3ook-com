<template>
  <div class="flex items-center gap-3 px-3 py-2 text-sm">
    <UCheckbox
      :model-value="group.checked"
      :disabled="disabled"
      :aria-label="group.label"
      data-sentry-element="heading-group-check"
      @update:model-value="emit('tick', $event === true)"
    />
    <span
      class="flex-1 min-w-0 truncate text-muted"
      v-text="group.label"
    />
    <span
      class="text-xs text-muted shrink-0"
      v-text="$t('indd_to_epub.possible_lines', { n: group.rows.length })"
    />
    <UButton
      v-if="group.shown.length"
      color="neutral"
      variant="ghost"
      size="xs"
      :icon="isOpen ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'"
      :aria-label="$t(`indd_to_epub.group_${isOpen ? 'hide' : 'show'}`, { n: group.shown.length })"
      :aria-expanded="isOpen"
      @click="isOpen = !isOpen"
    />
  </div>
  <slot v-if="isOpen" />
</template>

<script setup lang="ts">
const { t: $t } = useI18n()

const { group, disabled } = defineProps<{
  /** All the lines are ticked together, and those `shown` are listed one by one once it is opened. */
  group: { label: string, rows: unknown[], shown: unknown[], checked: boolean | 'indeterminate' }
  disabled?: boolean
}>()
const emit = defineEmits<{ tick: [isTicked: boolean] }>()
const isOpen = ref(false)
</script>
