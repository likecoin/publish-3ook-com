<template>
  <section class="flex flex-col gap-3">
    <h4
      class="font-semibold"
      v-text="$t('indd_to_epub.question_groups')"
    />
    <p
      class="text-sm text-muted"
      v-text="$t('indd_to_epub.question_groups_help')"
    />
    <p
      v-if="areLevelsUnsure"
      class="flex items-start gap-1.5 text-sm"
    >
      <UIcon
        name="i-heroicons-exclamation-triangle"
        class="text-warning shrink-0 mt-0.5"
      />
      {{ $t('indd_to_epub.question_groups_untold') }}
    </p>
    <ul class="border border-default rounded-lg divide-y divide-default">
      <li
        v-for="group in groups"
        :key="group.id"
        class="flex flex-col gap-2 px-3 py-2 text-sm"
      >
        <div class="flex items-center gap-3">
          <div
            class="flex-1 min-w-0"
            :class="INDENTS[group.level]"
          >
            <p
              class="line-clamp-2 break-words"
              :class="group.level ? 'font-medium' : 'text-muted'"
              v-text="group.titles[0]!.text"
            />
            <p
              class="text-xs text-muted"
              v-text="detailOf(group)"
            />
          </div>
          <USelect
            :model-value="group.level"
            :items="LEVEL_ITEMS"
            :disabled="disabled"
            :aria-label="$t('indd_to_epub.group_level', { title: group.titles[0]!.text })"
            data-sentry-element="group-level"
            size="sm"
            class="w-24 sm:w-28 shrink-0"
            @update:model-value="choose(group, $event as Level | 0)"
          />
        </div>
        <UAlert
          v-if="dropping === group.id"
          color="warning"
          variant="subtle"
          icon="i-heroicons-exclamation-triangle"
          :description="$t('indd_to_epub.group_drop', { n: group.listed })"
          :actions="[
            { label: $t('indd_to_epub.group_drop_cancel'), color: 'neutral', variant: 'solid', disabled, onClick: () => { dropping = null } },
            { label: $t('indd_to_epub.group_drop_confirm'), color: 'neutral', variant: 'outline', disabled, onClick: () => settle(group.id, 0) },
          ]"
          :ui="{ description: 'text-default' }"
        />
        <template v-else>
          <p
            v-for="warning in warningsOf(group)"
            :key="warning"
            class="flex items-start gap-1.5"
          >
            <UIcon
              name="i-heroicons-exclamation-triangle"
              class="text-warning shrink-0 mt-0.5"
            />
            {{ warning }}
          </p>
        </template>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import type { Level } from '@likecoin/docx-to-epub/idml'
import { LEVELS } from '~/utils/docxToEpub'
import { isUnlisted } from '~/utils/inddToEpub'

const { t: $t } = useI18n()

const { questions, disabled } = defineProps<{ questions: ReturnType<typeof useInddQuestions>, disabled?: boolean }>()
const { groups, setGroupLevel, areLevelsUnsure, notesOf, pageNameOf, navLevel, isSignedInNav } = questions
type Group = typeof groups.value[number]

const LEVEL_ITEMS = computed(() => [
  ...LEVELS.map(level => ({ label: $t('indd_to_epub.level', { level }), value: level })),
  { label: $t('indd_to_epub.group_body'), value: 0 },
])
const INDENTS: Record<number, string> = { 0: '', 1: '', 2: 'pl-2 sm:pl-4', 3: 'pl-4 sm:pl-8', 4: 'pl-6 sm:pl-12' }

const detailOf = ({ titles, isSection, isSigned, isInferred, level }: Group) => [
  isSection && level > 0 && isUnlisted({ isSection, isSigned, level }, navLevel.value, isSignedInNav.value) && $t('indd_to_epub.group_sections'),
  isSigned && $t('indd_to_epub.source_signed'),
  isInferred && $t('indd_to_epub.source_inferred'),
  $t('indd_to_epub.group_count', { n: titles.length }),
  pageNameOf(titles[0]!.index),
].filter(Boolean).join(' · ')

function warningsOf(group: Group): string[] {
  const { missing, same } = notesOf(group)
  const unlisted = group.isSection ? 0 : group.titles.filter(({ checked, level }) => checked && level > navLevel.value).length
  return [
    ...(group.listed && unlisted ? [$t('indd_to_epub.group_unlisted', { level: navLevel.value, n: unlisted })] : []),
    ...(group.listed && group.level !== group.given ? [$t('indd_to_epub.group_changed', { n: group.listed })] : []),
    ...missing.map(level => $t('indd_to_epub.group_missing', { level })),
    ...(same ? [$t('indd_to_epub.group_same', { title: same })] : []),
  ]
}

/** The group that is to be no titles once that is confirmed, as the printed contents has some of them. */
const dropping = ref<number | null>(null)
function settle(id: number, level: Level | 0) {
  dropping.value = null
  setGroupLevel(id, level)
}
function choose({ id, listed }: Group, level: Level | 0) {
  if (!level && listed) { dropping.value = id }
  else { settle(id, level) }
}
</script>
