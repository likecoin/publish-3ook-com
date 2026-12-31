<template>
  <section class="flex flex-col gap-4">
    <div class="flex flex-wrap items-center gap-2">
      <h4
        class="font-bold mr-auto"
        v-text="$t('docx_to_epub.report_title')"
      />
      <UBadge
        v-for="level in LEVELS"
        :key="level"
        :color="LEVEL_COLORS[level]"
        variant="subtle"
        size="sm"
        :label="$t(`docx_to_epub.report_badge_${level}`, { n: groups[level].length })"
      />
    </div>

    <div
      v-for="level in flaggedLevels(report)"
      :key="level"
      class="flex flex-col gap-2"
    >
      <h5
        class="flex items-center gap-1.5 text-sm font-semibold"
        :class="FLAGGED_STYLES[level].heading"
      >
        <UIcon :name="FLAGGED_STYLES[level].icon" />
        {{ $t(`docx_to_epub.report_${level}`, { n: groups[level].length }) }}
      </h5>
      <template
        v-for="group in byCode[level]"
        :key="group.code"
      >
        <UButton
          v-if="level === 'yellow' && group.items.length >= 2"
          color="warning"
          variant="subtle"
          size="xs"
          icon="i-heroicons-check"
          class="self-start"
          :label="$t('docx_to_epub.confirm_all', { n: group.items.length })"
          :disabled="group.items.every(item => confirmed.has(itemKey(item)))"
          @click="confirmed = confirmItems(confirmed, group.items)"
        />
        <div
          v-for="(item, index) in group.items"
          :key="`${itemKey(item)}#${index}`"
          class="flex flex-col gap-2 p-3 rounded-lg text-sm"
          :class="FLAGGED_STYLES[level].card"
        >
          <div>
            <p
              class="font-medium"
              v-text="said(item).message"
            />
            <p
              v-if="positionOf(item)"
              class="text-xs text-muted"
              v-text="positionOf(item)"
            />
            <details
              v-if="linesOf(item) > OPEN_LINES"
              class="mt-1 text-xs"
              :class="FLAGGED_STYLES[level].detail"
            >
              <summary
                class="cursor-pointer w-fit"
                v-text="$t('docx_to_epub.report_lines', { n: linesOf(item) })"
              />
              <p
                class="mt-1 max-h-80 overflow-y-auto break-words whitespace-pre-line"
                tabindex="0"
                v-text="said(item).detail"
              />
            </details>
            <p
              v-else-if="item.detail"
              class="mt-1 text-xs break-words whitespace-pre-line"
              :class="FLAGGED_STYLES[level].detail"
              v-text="said(item).detail"
            />
          </div>
          <UCheckbox
            v-if="level === 'yellow'"
            :model-value="confirmed.has(itemKey(item))"
            :label="$t('docx_to_epub.confirmed')"
            @update:model-value="toggle(item, !!$event)"
          />
        </div>
      </template>
    </div>

    <div
      v-if="groups.green.length"
      class="flex flex-col gap-2"
    >
      <h5
        class="flex items-center gap-1.5 text-sm font-semibold text-success"
      >
        <UIcon name="i-heroicons-check-circle" />
        {{ $t('docx_to_epub.report_green', { n: groups.green.length }) }}
      </h5>
      <ul class="flex flex-col gap-1 text-sm">
        <li
          v-for="(item, index) in groups.green"
          :key="`${itemKey(item)}#${index}`"
          class="flex items-start gap-2"
        >
          <UIcon
            name="i-heroicons-check"
            class="text-success shrink-0 mt-0.5"
          />
          <details
            v-if="item.detail"
            class="min-w-0"
          >
            <summary
              class="cursor-pointer"
              v-text="said(item).message"
            />
            <p
              class="mt-1 text-xs text-muted break-words whitespace-pre-line"
              v-text="said(item).detail"
            />
          </details>
          <span
            v-else
            v-text="said(item).message"
          />
        </li>
      </ul>
    </div>
  </section>
</template>

<script setup lang="ts">
import type { ParaInfo, ReportItem } from '@likecoin/docx-to-epub'
import { confirmItems, flaggedLevels, groupByCode, groupReport, itemKey, paragraphOpening } from '~/utils/docxToEpub'

const { t: $t } = useI18n()

const { report, paragraphs = [], wording } = defineProps<{
  report: ReportItem[]
  paragraphs?: ParaInfo[]
  /** Puts an item in the language of the page. Ticks go by the item as the converter gave it. */
  wording?: (item: ReportItem) => ReportItem
}>()
const confirmed = defineModel<Set<string>>('confirmed', { required: true })

const LEVELS = ['red', 'yellow', 'green'] as const
const LEVEL_COLORS = { red: 'error', yellow: 'warning', green: 'success' } as const
const FLAGGED_STYLES = {
  red: {
    heading: 'text-error',
    icon: 'i-heroicons-x-circle',
    card: 'bg-error/10 ring ring-error/25',
    detail: 'text-error',
  },
  yellow: {
    heading: 'text-warning',
    icon: 'i-heroicons-exclamation-triangle',
    card: 'bg-warning/10 ring ring-warning/25',
    detail: 'text-muted',
  },
} as const

/** Details of more lines than this are folded, as some books have over a hundred. */
const OPEN_LINES = 10
const linesOf = ({ detail }: ReportItem) => detail?.split('\n').length ?? 0

const groups = computed(() => groupReport(report))
const byCode = computed(() => ({
  red: groupByCode(groups.value.red),
  yellow: groupByCode(groups.value.yellow),
}))

const worded = computed(() => new Map(report.map(item => [item, wording?.(item) ?? item])))
const said = (item: ReportItem) => worded.value.get(item) ?? item

function positionOf(item: ReportItem) {
  const opening = item.paragraph === undefined ? '' : paragraphOpening(paragraphs, item.paragraph)
  const parts = [
    item.chapter,
    opening
      ? $t('docx_to_epub.paragraph_opening', { text: opening })
      : item.paragraph !== undefined && $t('docx_to_epub.paragraph_position', { n: item.paragraph + 1 }),
  ].filter(Boolean)
  return parts.join(' · ')
}

// Identical items share a key, so one tick confirms them all, which is what the download gate counts.
function toggle(item: ReportItem, isChecked: boolean) {
  const next = new Set(confirmed.value)
  if (isChecked) { next.add(itemKey(item)) }
  else { next.delete(itemKey(item)) }
  confirmed.value = next
}
</script>
