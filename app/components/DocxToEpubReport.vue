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
      v-if="groups.red.length"
      class="flex flex-col gap-2"
    >
      <h5
        class="flex items-center gap-1.5 text-sm font-semibold text-error"
      >
        <UIcon name="i-heroicons-x-circle" />
        {{ $t('docx_to_epub.report_red', { n: groups.red.length }) }}
      </h5>
      <div
        v-for="(item, index) in groups.red"
        :key="`${itemKey(item)}#${index}`"
        class="p-3 rounded-lg bg-error/10 ring ring-error/25 text-sm"
      >
        <p
          class="font-medium"
          v-text="item.message"
        />
        <p
          v-if="positionOf(item)"
          class="text-xs text-muted"
          v-text="positionOf(item)"
        />
        <p
          v-if="item.detail"
          class="mt-1 text-xs text-error break-words"
          v-text="item.detail"
        />
      </div>
    </div>

    <div
      v-if="groups.yellow.length"
      class="flex flex-col gap-2"
    >
      <h5
        class="flex items-center gap-1.5 text-sm font-semibold text-warning"
      >
        <UIcon name="i-heroicons-exclamation-triangle" />
        {{ $t('docx_to_epub.report_yellow', { n: groups.yellow.length }) }}
      </h5>
      <div
        v-for="(item, index) in groups.yellow"
        :key="`${itemKey(item)}#${index}`"
        class="flex flex-col gap-2 p-3 rounded-lg bg-warning/10 ring ring-warning/25 text-sm"
      >
        <div>
          <p
            class="font-medium"
            v-text="item.message"
          />
          <p
            v-if="positionOf(item)"
            class="text-xs text-muted"
            v-text="positionOf(item)"
          />
          <p
            v-if="item.detail"
            class="mt-1 text-xs text-muted break-words"
            v-text="item.detail"
          />
        </div>
        <UCheckbox
          :model-value="confirmed.has(itemKey(item))"
          :label="$t('docx_to_epub.confirmed')"
          @update:model-value="toggle(item, !!$event)"
        />
      </div>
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
          <span v-text="item.message" />
        </li>
      </ul>
    </div>
  </section>
</template>

<script setup lang="ts">
import type { ReportItem } from '@likecoin/docx-to-epub'
import { groupReport, itemKey } from '~/utils/docxToEpub'

const { t: $t } = useI18n()

const { report } = defineProps<{ report: ReportItem[] }>()
const confirmed = defineModel<Set<string>>('confirmed', { required: true })

const LEVELS = ['red', 'yellow', 'green'] as const
const LEVEL_COLORS = { red: 'error', yellow: 'warning', green: 'success' } as const

const groups = computed(() => groupReport(report))

function positionOf(item: ReportItem) {
  const parts = [
    item.chapter,
    item.paragraph !== undefined && $t('docx_to_epub.paragraph_position', { n: item.paragraph + 1 }),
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
