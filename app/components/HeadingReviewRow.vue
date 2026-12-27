<template>
  <div class="flex items-center gap-3 px-3 py-2 text-sm">
    <!-- Sentry notes a click by data-sentry-element, and not by the label, which holds the title. -->
    <UCheckbox
      :model-value="row.checked"
      :disabled="disabled"
      :aria-label="row.text"
      data-sentry-element="heading-check"
      @update:model-value="emit('role', $event ? roleOfLevel(row.level) : 'body')"
    />
    <span
      class="flex-1 min-w-0 truncate"
      :class="[INDENTS[row.level], row.checked ? 'font-medium' : 'text-muted']"
      v-text="row.text"
    />
    <span
      v-if="row.suggestion"
      class="text-xs text-warning shrink-0"
      v-text="row.suggestion === 'body'
        ? $t('docx_to_epub.ai_suggests_body')
        : $t('docx_to_epub.ai_suggests_level', { level: row.suggestion.toUpperCase() })"
    />
    <USelect
      :model-value="row.level"
      :items="LEVEL_ITEMS"
      :disabled="disabled"
      :aria-label="`${row.text} · ${$t('docx_to_epub.column_level')}`"
      data-sentry-element="heading-level"
      size="sm"
      class="w-24"
      @update:model-value="emit('role', roleOfLevel($event as Level))"
    />
    <UBadge
      :color="row.source === 'word' ? 'neutral' : 'primary'"
      variant="subtle"
      size="sm"
      class="w-20 justify-center hidden sm:inline-flex"
      :label="source"
    />
  </div>
</template>

<script setup lang="ts">
import type { IdmlLabel, Level } from '@likecoin/docx-to-epub/idml'
import { LEVELS, roleOfLevel } from '~/utils/docxToEpub'
import type { HeadingRow } from '~/utils/docxToEpub'
import type { TitleCandidate } from '~/utils/inddToEpub'

const { t: $t } = useI18n()

const { row, disabled } = defineProps<{ row: TitleCandidate & HeadingRow<Level>, disabled?: boolean }>()
const emit = defineEmits<{ role: [role: IdmlLabel['role']] }>()

const LEVEL_ITEMS = computed(() => LEVELS.map(level => ({ label: $t('indd_to_epub.level', { level }), value: level })))
const INDENTS: Record<number, string> = { 1: '', 2: 'pl-4', 3: 'pl-8', 4: 'pl-12' }

const source = computed(() => {
  if (row.possible !== undefined) { return $t('indd_to_epub.source_possible') }
  return row.source === 'word' ? $t('indd_to_epub.source_file') : $t(`docx_to_epub.source_${row.source}`)
})
</script>
