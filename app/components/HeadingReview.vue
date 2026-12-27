<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <p class="flex flex-wrap items-center gap-2 text-sm">
        {{ $t('indd_to_epub.levels_summary', { nav: navLevel, split: splitLevels.join($t('docx_to_epub.list_separator')) }) }}
        <template v-if="unlisted">
          {{ $t('indd_to_epub.levels_unlisted', { n: unlisted }) }}
        </template>
        <template v-if="publisher">
          {{ $t('indd_to_epub.publisher_filled', { publisher }) }}
        </template>
        <UButton
          color="neutral"
          variant="link"
          size="sm"
          :label="$t('indd_to_epub.levels_change')"
          :disabled="disabled"
          @click="emit('levels')"
        />
      </p>
      <UButton
        color="neutral"
        variant="outline"
        icon="i-heroicons-arrow-path"
        :label="$t('docx_to_epub.ai_recheck')"
        :disabled="disabled"
        @click="emit('ai', { isFull: true })"
      />
    </div>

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
          class="w-24"
          v-text="$t('docx_to_epub.column_level')"
        />
        <span
          class="w-20 hidden sm:block"
          v-text="$t('docx_to_epub.column_source')"
        />
      </div>
      <HeadingReviewRow
        v-for="row in mainRows"
        :key="row.index"
        :row="row"
        :disabled="disabled"
        :can-join="joinable.has(row.index)"
        :is-joined="joined.has(row.index)"
        @role="setRole(row.index, $event)"
        @join="joinNext(row.index)"
        @part="part(row.index)"
      />
      <template v-if="possibleLines.length || groups.length">
        <p
          class="px-3 py-2 bg-elevated/50 text-xs text-muted"
          v-text="$t('indd_to_epub.possible_titles', { n: possibleLines.length || groups.length })"
        />
        <template
          v-for="{ id, rows: own, unticked, sample, level, checked } in groups"
          :key="`group-${id}`"
        >
          <div class="flex items-center gap-3 px-3 py-2 text-sm">
            <UCheckbox
              :model-value="checked"
              :disabled="disabled"
              :aria-label="unticked.length ? sample : $t('indd_to_epub.possible_ticked')"
              data-sentry-element="heading-group-check"
              @update:model-value="tickGroup(own, unticked, level, $event === true)"
            />
            <span
              class="flex-1 min-w-0 truncate text-muted"
              v-text="unticked.length ? sample : $t('indd_to_epub.possible_ticked')"
            />
            <span
              class="text-xs text-muted shrink-0"
              v-text="$t('indd_to_epub.possible_lines', { n: own.length })"
            />
            <UButton
              v-if="unticked.length"
              color="neutral"
              variant="ghost"
              size="xs"
              :icon="openGroups.has(id) ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'"
              :aria-label="$t(`docx_to_epub.optional_${openGroups.has(id) ? 'hide' : 'show'}`, { n: unticked.length })"
              :aria-expanded="openGroups.has(id)"
              @click="toggleGroup(id)"
            />
          </div>
          <template v-if="openGroups.has(id)">
            <HeadingReviewRow
              v-for="row in unticked"
              :key="row.index"
              :row="row"
              :disabled="disabled"
              :can-join="joinable.has(row.index)"
              :is-joined="joined.has(row.index)"
              @role="setRole(row.index, $event)"
              @join="joinNext(row.index)"
              @part="part(row.index)"
            />
          </template>
        </template>
        <HeadingReviewRow
          v-for="row in possibleLines"
          :key="row.index"
          :row="row"
          :disabled="disabled"
          :can-join="joinable.has(row.index)"
          :is-joined="joined.has(row.index)"
          @role="setRole(row.index, $event)"
          @join="joinNext(row.index)"
          @part="part(row.index)"
        />
      </template>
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
      <template v-if="isShowingOptional">
        <HeadingReviewRow
          v-for="row in optionalRows"
          :key="row.index"
          :row="row"
          :disabled="disabled"
          :can-join="joinable.has(row.index)"
          :is-joined="joined.has(row.index)"
          @role="setRole(row.index, $event)"
          @join="joinNext(row.index)"
          @part="part(row.index)"
        />
      </template>
    </div>
    <UAlert
      v-else
      color="neutral"
      variant="subtle"
      icon="i-heroicons-information-circle"
      :title="$t('docx_to_epub.no_headings')"
    />
    <HeadingSearch
      :headings="headings"
      :page-name-of="pageNameOf"
      :disabled="disabled"
    />
  </div>
</template>

<script setup lang="ts">
import { roleOfLevel } from '~/utils/docxToEpub'
import type { NavLevel } from '~/utils/inddQuestions'
import { possibleGroups } from '~/utils/inddToEpub'

const { t: $t } = useI18n()
const { upgradeSessionPermissions, isAuthenticating } = useAuth()

const { headings, navLevel, publisher, pageNameOf, disabled } = defineProps<{
  headings: ReturnType<typeof useHeadingReview>
  navLevel: NavLevel
  /** The publisher that was filled in from the imprint. */
  publisher?: string
  /** The page of the PDF a line is on, null where it was not found. */
  pageNameOf: (index: number) => string | null
  disabled?: boolean
}>()
const emit = defineEmits<{ ai: [options: { isResuming?: boolean, isFull?: boolean }], levels: [] }>()
const { rows, gaps, aiHeadings, aiFailure, aiResume, isTrusted, splitLevels, setRole, setRoles, setAll, joinable, joined, joinNext, part } = headings

// Titles ticked or moved here may be deeper than the contents go.
const unlisted = computed(() => rows.value.filter(({ checked, level }) => checked && level > navLevel).length)

const isShowingOptional = ref(false)
// Lines the build leaves as body text unless ticked, kept after the titles so they do not break up the outline.
const optionalRows = computed(() => rows.value.filter(row => !row.isHeading && !row.checked && row.possible === undefined))
// Many of these are ticked by how they are set, and then stand among the titles one by one.
const groups = computed(() => possibleGroups(rows.value).map(({ id, rows: own }) => {
  const ticked = own.filter(({ checked }) => checked)
  return {
    id,
    rows: own,
    unticked: own.filter(({ checked }) => !checked),
    // Those ticked are among the titles above.
    sample: own.filter(({ checked }) => !checked).slice(0, 3).map(({ text }) => text).join($t('docx_to_epub.list_separator')),
    level: (ticked[0] ?? own[0]!).level,
    checked: ticked.length === own.length || (ticked.length ? 'indeterminate' as const : false),
  }
}))
const openGroups = ref(new Set<number>())
function toggleGroup(id: number) {
  if (!openGroups.value.delete(id)) { openGroups.value.add(id) }
}
// Those ticked one by one keep the levels they have.
function tickGroup(own: { index: number }[], unticked: { index: number }[], level: NavLevel, isTicked: boolean) {
  setRoles((isTicked ? unticked : own).map(({ index }) => index), isTicked ? roleOfLevel(level) : 'body')
}
const possibleLines = computed(() => (groups.value.length ? [] : rows.value.filter(row => row.possible !== undefined && !row.checked)))
const mainRows = computed(() => rows.value.filter(row => row.isHeading || row.checked))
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
