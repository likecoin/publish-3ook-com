<template>
  <div class="flex flex-col gap-8">
    <p
      class="text-sm text-muted"
      v-text="$t(isMatched ? 'indd_to_epub.questions_matched' : 'indd_to_epub.questions_help')"
    />

    <section
      v-if="named.length"
      class="flex flex-col gap-3"
    >
      <h4
        class="font-semibold"
        v-text="$t(`indd_to_epub.question_${namesAsked!}`)"
      />
      <UFormField
        v-for="{ key, printed, uses, isSame, isFound, company } in named"
        :key="key"
        :label="$t(key === 'date' ? 'indd_to_epub.date_label' : `docx_to_epub.${key}_label`)"
      >
        <UInput
          v-model="meta[key]"
          :type="key === 'date' ? 'date' : 'text'"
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
            {{ company && meta.publisher === uses[0] ? $t('indd_to_epub.question_names_brand', { company, brand: uses[0] }) : $t('indd_to_epub.question_names_same') }}
          </span>
          <span
            v-else-if="isSame === false || isFound"
            class="flex flex-wrap items-center gap-2 text-default"
          >
            <UIcon
              name="i-heroicons-exclamation-triangle"
              class="text-warning shrink-0"
            />
            {{ isFound ? $t('indd_to_epub.question_title_found') : printed ? $t('indd_to_epub.question_names_differ', { printed }) : $t('indd_to_epub.question_title_unseen', { title: meta.title }) }}
            <UButton
              v-for="use in uses"
              :key="use"
              color="neutral"
              variant="outline"
              size="xs"
              class="max-w-full whitespace-normal text-left"
              :disabled="disabled"
              :label="uses.length === 1 && use === printed ? $t('indd_to_epub.question_names_use') : $t('indd_to_epub.question_names_use_this', { text: use })"
              @click="meta[key] = use"
            />
          </span>
          <template v-else-if="printed">
            {{ $t('indd_to_epub.question_names_differ', { printed }) }}
          </template>
        </template>
      </UFormField>
    </section>

    <!-- Nothing in the files is taken for it, so it is left to whoever makes the book. -->
    <section class="flex flex-col gap-3">
      <h4
        class="font-semibold"
        v-text="$t('indd_to_epub.question_producer')"
      />
      <UFormField
        :label="$t('indd_to_epub.producer_label')"
        :hint="$t('indd_to_epub.producer_optional')"
        :help="$t('indd_to_epub.producer_help')"
        class="max-w-lg"
      >
        <UInput
          v-model="meta.producer"
          :disabled="disabled"
          class="w-full"
        />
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
        v-text="$t(isWrongFile ? 'indd_to_epub.question_version_wrong' : 'indd_to_epub.question_version_help')"
      />
    </section>

    <InddTitleGroups
      v-if="questions.groups.value.length > 1"
      :questions="questions"
      :disabled="disabled"
    />
    <InddParts
      v-if="questions.parts.value.length"
      :questions="questions"
      :headings="headings"
      :disabled="disabled"
    />

    <InddJacket
      v-if="jacketTexts.length"
      v-model="jacketChosen"
      :texts="jacketTexts"
      :disabled="disabled"
    />

    <section class="flex flex-col gap-4">
      <h4
        class="font-semibold"
        v-text="$t('indd_to_epub.question_levels')"
      />
      <URadioGroup
        v-if="navLevels.length"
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
import { isNeverListed, isUnlisted, isWithinChapter } from '~/utils/inddToEpub'
import type { SplitLevel } from '~/utils/inddToEpub'

const { t: $t } = useI18n()

const { questions, headings, wording, disabled } = defineProps<{
  questions: ReturnType<typeof useInddQuestions>
  headings: ReturnType<typeof useHeadingReview>
  wording?: (item: ReportItem) => ReportItem
  disabled?: boolean
}>()
const meta = defineModel<BookMeta>('meta', { required: true })
const emit = defineEmits<{ files: [] }>()
const { named, namesAsked, versions, navLevel, usualNavLevel, isSignedInNav, printedLevel, isNavUnsure, jacketChosen, jacketTexts, isMatched } = questions
const { rows, main, navLevels, splitLevels, splitOffered } = headings
const hasSections = computed(() => rows.value.some(row => row.checked && isWithinChapter(row)))

// Such a book cannot be downloaded.
const isWrongFile = computed(() => versions.value.some(({ level }) => level === 'red'))
const DIFFERENCES_SHOWN = 3
/** What differs and where; the report has what to do about it. */
const differences = computed(() => versions.value.flatMap((item) => {
  const [indd, pdf] = item.message.match(/\d+/g) ?? []
  const places = (wording?.(item) ?? item).detail?.split('\n') ?? []
  return [
    $t(`indd_to_epub.question_version_${item.code.replaceAll('-', '_')}`, { indd, pdf }),
    ...places.slice(0, DIFFERENCES_SHOWN),
    ...(places.length > DIFFERENCES_SHOWN ? [$t('indd_to_epub.question_version_more', { n: places.length - DIFFERENCES_SHOWN })] : []),
  ]
}).join('\n'))

const ticked = computed(() => main.value.filter(({ checked }) => checked))
const listable = computed(() => rows.value.filter(row => row.checked && !isNeverListed(row)))
const describe = (level: number) => {
  const example = listable.value.find(row => row.level === level)?.text.trim()
  return example && $t('indd_to_epub.level_example', { title: example })
}
// Radio and checkbox groups take their values as text.
const navItems = computed(() => navLevels.value.map(level => ({
  value: String(level),
  label: $t('indd_to_epub.nav_level_item', { level, n: listable.value.filter(row => !isUnlisted(row, level, level === navLevel.value ? isSignedInNav.value : level > usualNavLevel.value)).length }),
  description: describe(level),
})))
const navValue = computed({
  get: () => String(navLevel.value),
  set: (value: string) => { navLevel.value = Number(value) as NavLevel },
})
const navHelp = computed(() => [
  printedLevel.value ? $t('indd_to_epub.nav_level_printed', { level: printedLevel.value }) : $t('indd_to_epub.nav_level_untold'),
  ...(hasSections.value ? [$t('indd_to_epub.nav_level_sections')] : []),
].join('\n'))

const splitItems = computed(() => splitOffered.value.map(level => ({
  value: String(level),
  label: $t('indd_to_epub.split_levels_item', { level, n: ticked.value.filter(row => row.level === level).length }),
  description: describe(level),
  disabled: disabled || level === navLevels.value[0],
})))
const splitValues = computed({
  get: () => splitLevels.value.map(String),
  set: (values: string[]) => { splitLevels.value = values.map(value => Number(value) as SplitLevel) },
})
</script>
