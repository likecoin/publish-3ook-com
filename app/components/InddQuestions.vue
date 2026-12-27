<template>
  <div class="flex flex-col gap-8">
    <p
      class="text-sm text-muted"
      v-text="$t('indd_to_epub.questions_help')"
    />

    <section
      v-if="names.length"
      class="flex flex-col gap-3"
    >
      <h4
        class="font-semibold"
        v-text="$t('indd_to_epub.question_names')"
      />
      <UFormField
        v-for="{ key, printed, isSame, label } in names"
        :key="key"
        :label="label"
      >
        <UInput
          v-model="meta[key]"
          :disabled="disabled"
          class="w-full max-w-lg"
        />
        <template #help>
          <span
            v-if="isSame"
            class="flex items-center gap-1"
          >
            <UIcon
              name="i-heroicons-check-circle"
              class="text-success shrink-0"
            />
            {{ $t('indd_to_epub.question_names_same') }}
          </span>
          <span
            v-else
            class="flex flex-wrap items-center gap-2 text-default"
          >
            <UIcon
              name="i-heroicons-exclamation-triangle"
              class="text-warning shrink-0"
            />
            {{ $t('indd_to_epub.question_names_differ', { printed }) }}
            <UButton
              color="neutral"
              variant="outline"
              size="xs"
              :disabled="disabled"
              :label="$t('indd_to_epub.question_names_use')"
              @click="meta[key] = printed"
            />
          </span>
        </template>
      </UFormField>
    </section>

    <section
      v-if="versions.length"
      class="flex flex-col gap-3"
    >
      <h4
        class="font-semibold"
        v-text="$t('indd_to_epub.question_version')"
      />
      <UAlert
        color="warning"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        :title="$t('indd_to_epub.question_version_differ')"
        :description="differences"
        :actions="[{ label: $t('indd_to_epub.question_version_change'), color: 'neutral', variant: 'outline', disabled, onClick: () => emit('files') }]"
        :ui="{ title: 'text-highlighted', description: 'text-default whitespace-pre-line break-words' }"
      />
      <p
        class="text-sm text-muted"
        v-text="$t('indd_to_epub.question_version_help')"
      />
    </section>

    <section class="flex flex-col gap-4">
      <h4
        class="font-semibold"
        v-text="$t('indd_to_epub.question_levels')"
      />
      <URadioGroup
        v-model="navValue"
        :legend="$t('indd_to_epub.nav_level')"
        :items="navItems"
        :disabled="disabled"
      />
      <p
        class="flex items-start gap-1.5 text-sm"
        :class="isNavUnsure ? 'text-default' : 'text-muted'"
      >
        <UIcon
          v-if="isNavUnsure"
          name="i-heroicons-exclamation-triangle"
          class="text-warning shrink-0 mt-0.5"
        />
        {{ navHelp }}
      </p>
      <UCheckboxGroup
        v-model="splitValues"
        :legend="$t('indd_to_epub.split_levels')"
        :items="splitItems"
      />
      <p
        class="text-sm text-muted"
        v-text="$t('indd_to_epub.split_levels_help')"
      />
    </section>
  </div>
</template>

<script setup lang="ts">
import type { BookMeta, ReportItem } from '@likecoin/docx-to-epub'
import type { NavLevel } from '~/utils/inddQuestions'
import { NAV_LEVELS } from '~/utils/inddQuestions'
import { SPLIT_LEVELS_OFFERED } from '~/utils/inddToEpub'

const { t: $t } = useI18n()

const { questions, headings, wording, disabled } = defineProps<{
  questions: ReturnType<typeof useInddQuestions>
  headings: ReturnType<typeof useHeadingReview>
  wording?: (item: ReportItem) => ReportItem
  disabled?: boolean
}>()
const meta = defineModel<BookMeta>('meta', { required: true })
const emit = defineEmits<{ files: [] }>()
const { named, versions, navLevel, printedLevel, isNavUnsure } = questions
const { rows, splitLevels } = headings

const names = computed(() => (['title', 'author'] as const).flatMap((key) => {
  const one = named.value[key]
  return one ? [{ key, ...one, label: $t(`docx_to_epub.${key}_label`) }] : []
}))

const DIFFERENCES_SHOWN = 3
const differences = computed(() => versions.value.map(item => wording?.(item) ?? item).flatMap(({ message, detail }) => [
  message, ...(detail?.split('\n').slice(0, DIFFERENCES_SHOWN) ?? []),
]).join('\n'))

const countOf = (isCounted: (level: number) => boolean) => rows.value.filter(({ level, checked }) => checked && isCounted(level)).length
const navItems = computed(() => {
  const deepest = Math.max(navLevel.value, ...rows.value.filter(({ checked }) => checked).map(({ level }) => level))
  return NAV_LEVELS.filter(level => level <= deepest).map(value => ({
    value: String(value),
    label: $t('indd_to_epub.nav_level_item', { level: value, n: countOf(level => level <= value) }),
  }))
})
// Radio and checkbox groups take their values as text.
const navValue = computed({
  get: () => String(navLevel.value),
  set: (value: string) => { navLevel.value = Number(value) as NavLevel },
})
const navHelp = computed(() => $t(`indd_to_epub.nav_level_${printedLevel.value ? 'printed' : 'untold'}`, { level: printedLevel.value ?? navLevel.value }))

// A level that is not offered stays only where it is the one the book has.
const splitChoices = computed(() => [...new Set([...SPLIT_LEVELS_OFFERED, ...splitLevels.value])])
const splitItems = computed(() => splitChoices.value.map(value => ({
  value: String(value),
  label: $t('indd_to_epub.split_levels_item', { level: value, n: countOf(level => level === value) }),
  // The book is split at one level at least.
  disabled: disabled || (splitLevels.value.length === 1 && splitLevels.value[0] === value),
})))
const splitValues = computed({
  get: () => splitLevels.value.map(String),
  set: (values: string[]) => { splitLevels.value = splitChoices.value.filter(level => values.includes(String(level))) },
})
</script>
