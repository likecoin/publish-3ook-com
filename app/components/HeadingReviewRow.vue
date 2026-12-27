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
    <UButton
      v-if="canJoin"
      color="neutral"
      variant="ghost"
      size="xs"
      class="shrink-0"
      icon="i-heroicons-link"
      :title="$t('indd_to_epub.title_join')"
      :aria-label="`${$t('indd_to_epub.title_join')} · ${row.text}`"
      :disabled="disabled"
      data-sentry-element="heading-join"
      @click="emit('join')"
    />
    <UButton
      v-if="isJoined"
      color="neutral"
      variant="ghost"
      size="xs"
      class="shrink-0"
      icon="i-heroicons-scissors"
      :title="$t('indd_to_epub.title_part')"
      :aria-label="`${$t('indd_to_epub.title_part')} · ${row.text}`"
      :disabled="disabled"
      data-sentry-element="heading-part"
      @click="emit('part')"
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
import { isNeverListed } from '~/utils/inddToEpub'
import type { TitleCandidate } from '~/utils/inddToEpub'

const { t: $t } = useI18n()

const { row, canJoin, isJoined, disabled } = defineProps<{
  row: TitleCandidate & HeadingRow<Level>
  /** Whether the next title may be a second line of this one. */
  canJoin?: boolean
  /** Whether it was put together from several lines. */
  isJoined?: boolean
  disabled?: boolean
}>()
const emit = defineEmits<{ role: [role: IdmlLabel['role']], join: [], part: [] }>()

const LEVEL_ITEMS = computed(() => LEVELS.map(level => ({ label: $t('indd_to_epub.level', { level }), value: level })))
const INDENTS: Record<number, string> = { 1: '', 2: 'pl-4', 3: 'pl-8', 4: 'pl-12' }

const source = computed(() => {
  if (isNeverListed(row)) { return $t('indd_to_epub.source_section') }
  if (row.isSigned) { return $t('indd_to_epub.source_signed') }
  if (row.isInferred) { return $t('indd_to_epub.source_inferred') }
  if (row.isAdded) { return $t('indd_to_epub.source_added') }
  if (row.possible !== undefined) { return $t('indd_to_epub.source_possible') }
  return row.source === 'word' ? $t('indd_to_epub.source_file') : $t(`docx_to_epub.source_${row.source}`)
})
</script>
