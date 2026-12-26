<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <UCheckboxGroup
        v-model="splitValues"
        :legend="$t('indd_to_epub.split_levels')"
        :items="splitLevelItems"
        orientation="horizontal"
      />
      <UButton
        color="neutral"
        variant="outline"
        icon="i-heroicons-arrow-path"
        :label="$t('docx_to_epub.ai_recheck')"
        :disabled="disabled"
        @click="emit('ai', { isFull: true })"
      />
    </div>

    <p
      class="text-sm text-muted"
      v-text="$t('indd_to_epub.split_levels_help')"
    />

    <UAlert
      v-if="isUnsplit"
      color="warning"
      variant="subtle"
      icon="i-heroicons-information-circle"
      :title="$t('indd_to_epub.split_levels_unused')"
    />
    <UAlert
      v-if="gaps.length"
      color="warning"
      variant="subtle"
      icon="i-heroicons-exclamation-triangle"
      :title="$t('docx_to_epub.gaps_title', { n: gaps.length })"
      :description="gapsDescription"
      :ui="{ description: 'whitespace-pre-line' }"
    />
    <UAlert
      v-if="aiFailure === 'permission'"
      color="warning"
      variant="subtle"
      icon="i-heroicons-lock-closed"
      :title="$t('docx_to_epub.ai_permission')"
      :actions="[{
        label: $t('docx_to_epub.ai_permission_action'),
        color: 'neutral',
        variant: 'solid',
        loading: isAuthenticating,
        disabled,
        onClick: upgradeAndRetry,
      }]"
    />
    <UAlert
      v-else-if="aiFailure === 'quota'"
      color="neutral"
      variant="subtle"
      icon="i-heroicons-clock"
      :title="$t('docx_to_epub.ai_quota')"
      :description="$t('indd_to_epub.ai_fallback')"
      :actions="resumeActions"
    />
    <UAlert
      v-else-if="aiFailure === 'failed'"
      color="error"
      variant="subtle"
      icon="i-heroicons-exclamation-circle"
      :title="$t('docx_to_epub.ai_failed')"
      :description="$t('indd_to_epub.ai_fallback')"
      :actions="resumeActions"
    />
    <UAlert
      v-else-if="aiNotice"
      color="warning"
      variant="subtle"
      icon="i-heroicons-exclamation-triangle"
      :title="aiNotice.title"
      :description="aiNotice.description"
    />

    <div
      v-if="rows.length"
      class="border border-default rounded-lg divide-y divide-default"
    >
      <div class="flex items-center gap-3 px-3 py-2 bg-elevated/50 text-xs text-muted">
        <UCheckbox
          :model-value="allChecked"
          :disabled="disabled"
          :aria-label="$t('docx_to_epub.select_all')"
          @update:model-value="setAll($event === true)"
        />
        <span
          class="flex-1"
          v-text="$t('docx_to_epub.column_heading')"
        />
        <span
          class="w-20"
          v-text="$t('docx_to_epub.column_level')"
        />
        <span
          class="w-20 hidden sm:block"
          v-text="$t('docx_to_epub.column_source')"
        />
      </div>
      <div
        v-for="row in listedRows"
        :key="row.index"
        class="flex items-center gap-3 px-3 py-2 text-sm"
      >
        <!-- Sentry notes a click by data-sentry-element, and not by the label, which holds the title. -->
        <UCheckbox
          :model-value="row.checked"
          :disabled="disabled"
          :aria-label="row.text"
          data-sentry-element="heading-check"
          @update:model-value="setRole(row.index, $event ? roleOfLevel(row.level) : 'body')"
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
          class="w-20"
          @update:model-value="setRole(row.index, roleOfLevel($event as 1 | 2 | 3))"
        />
        <UBadge
          :color="row.source === 'word' ? 'neutral' : 'primary'"
          variant="subtle"
          size="sm"
          class="w-20 justify-center hidden sm:inline-flex"
          :label="row.source === 'word' ? $t('indd_to_epub.source_file') : $t(`docx_to_epub.source_${row.source}`)"
        />
      </div>
      <UButton
        v-if="optionalRows.length"
        color="neutral"
        variant="ghost"
        size="sm"
        block
        :icon="isShowingOptional ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'"
        :label="$t(`docx_to_epub.optional_${isShowingOptional ? 'hide' : 'show'}`, { n: optionalRows.length })"
        :aria-expanded="isShowingOptional"
        @click="isShowingOptional = !isShowingOptional"
      />
    </div>
    <UAlert
      v-else
      color="neutral"
      variant="subtle"
      icon="i-heroicons-information-circle"
      :title="$t('docx_to_epub.no_headings')"
    />
  </div>
</template>

<script setup lang="ts">
import { roleOfLevel } from '~/utils/docxToEpub'
import { SPLIT_LEVELS } from '~/utils/inddToEpub'

const { t: $t } = useI18n()
const { upgradeSessionPermissions, isAuthenticating } = useAuth()

const { headings, disabled } = defineProps<{ headings: ReturnType<typeof useHeadingReview>, disabled?: boolean }>()
const emit = defineEmits<{ ai: [options: { isResuming?: boolean, isFull?: boolean }] }>()
const { rows, gaps, aiHeadings, aiFailure, aiResume, isTrusted, splitLevels, setRole, setAll } = headings

const LEVEL_ITEMS = [
  { label: 'H1', value: 1 },
  { label: 'H2', value: 2 },
  { label: 'H3', value: 3 },
]
const INDENTS: Record<number, string> = { 1: '', 2: 'pl-4', 3: 'pl-8' }

const ticked = computed(() => rows.value.filter(row => row.checked))
const splitLevelItems = computed(() => SPLIT_LEVELS.map(value => ({
  label: $t('indd_to_epub.split_levels_item', { level: `H${value}`, n: ticked.value.filter(row => row.level === value).length }),
  value: String(value),
  // The book is split at one level at least.
  disabled: disabled || (splitLevels.value.length === 1 && splitLevels.value[0] === value),
})))
// A checkbox group takes its values as text.
const splitValues = computed({
  get: () => splitLevels.value.map(String),
  set: (values: string[]) => { splitLevels.value = SPLIT_LEVELS.filter(level => values.includes(String(level))) },
})
// Titles may be unticked or moved to other levels after the choice.
const isUnsplit = computed(() => ticked.value.length > 1 && !ticked.value.some(row => splitLevels.value.includes(row.level)))

const isShowingOptional = ref(false)
// Lines the build leaves as body text unless ticked, kept after the titles so they do not break up the outline.
const optionalRows = computed(() => rows.value.filter(row => !row.isHeading && !row.checked))
const mainRows = computed(() => rows.value.filter(row => row.isHeading || row.checked))
const listedRows = computed(() => [...mainRows.value, ...(isShowingOptional.value ? optionalRows.value : [])])
const allChecked = computed(() => {
  if (mainRows.value.length && mainRows.value.every(row => row.checked)) { return true }
  return mainRows.value.some(row => row.checked) ? 'indeterminate' as const : false
})

async function upgradeAndRetry() {
  if (await upgradeSessionPermissions()) { emit('ai', { isResuming: true }) }
}

const gapsDescription = computed(() => gaps.value.map(gap => $t('docx_to_epub.gap', gap)).join('\n'))
// Counts what was ticked for the author, or where nothing was, what is left to them.
const aiNotice = computed(() => {
  const { ticked, all } = aiHeadings.value
  return all
    ? {
        title: ticked ? $t('docx_to_epub.ai_judged_title', { n: ticked }) : $t('docx_to_epub.ai_suggested_title', { n: all }),
        description: $t(`indd_to_epub.${isTrusted.value ? 'ai_suggested' : 'ai_judged'}_description`),
      }
    : null
})
const resumeActions = computed(() => (aiResume.value
  ? [{
      label: $t('docx_to_epub.ai_resume', aiResume.value),
      color: 'neutral' as const,
      variant: 'outline' as const,
      disabled,
      onClick: () => { emit('ai', { isResuming: true }) },
    }]
  : []))
</script>
