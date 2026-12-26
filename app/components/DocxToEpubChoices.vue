<template>
  <section class="flex flex-col gap-4 p-4 rounded-lg bg-elevated/50 ring ring-default">
    <h4
      class="font-bold"
      v-text="$t('docx_to_epub.choices_title')"
    />

    <div
      v-if="markedTitles.length"
      class="flex flex-col gap-2"
    >
      <p
        class="text-sm font-medium"
        v-text="$t('docx_to_epub.title_marks_title', { n: markedTitles.length })"
      />
      <p
        class="text-xs text-muted break-words"
        v-text="$t('docx_to_epub.title_marks_examples', { text: titleExamples })"
      />
      <URadioGroup
        :model-value="choices.stripTitleMarks === undefined ? undefined : choices.stripTitleMarks ? 'strip' : 'keep'"
        :items="titleMarkItems"
        :disabled="disabled"
        orientation="horizontal"
        :ui="{ fieldset: 'flex-wrap', wrapper: 'w-auto' }"
        :aria-label="$t('docx_to_epub.title_marks_title', { n: markedTitles.length })"
        @update:model-value="choices = { ...choices, stripTitleMarks: $event === 'strip' }"
      />
    </div>

    <div
      v-if="tabName !== null"
      class="flex flex-col gap-2"
    >
      <p
        class="text-sm font-medium"
        v-text="$t('docx_to_epub.tab_name_title', { name: tabName })"
      />
      <p
        class="text-xs text-muted"
        v-text="$t('docx_to_epub.tab_name_hint')"
      />
      <URadioGroup
        :model-value="choices.dropTabName === undefined ? undefined : choices.dropTabName ? 'drop' : 'keep'"
        :items="contentsPagesItems"
        :disabled="disabled"
        orientation="horizontal"
        :ui="{ fieldset: 'flex-wrap', wrapper: 'w-auto' }"
        :aria-label="$t('docx_to_epub.tab_name_title', { name: tabName })"
        @update:model-value="choices = { ...choices, dropTabName: $event === 'drop' }"
      />
    </div>

    <div
      v-if="contentsPages.length"
      class="flex flex-col gap-2"
    >
      <p
        class="text-sm font-medium"
        v-text="contentsTitle"
      />
      <p
        class="text-xs text-muted"
        v-text="contentsHint"
      />
      <ul class="px-3 py-2 border border-default rounded-lg max-h-40 overflow-y-auto bg-default text-xs text-muted">
        <li
          v-for="(line, i) in contentsLines"
          :key="i"
          class="break-words"
        >
          <span v-text="line.text" />
          <UBadge
            v-if="line.isOdd"
            class="ms-2"
            color="warning"
            variant="subtle"
            size="sm"
            :label="$t('docx_to_epub.contents_pages_no_page')"
          />
        </li>
      </ul>
      <p
        v-if="contentsLines.some(({ isOdd }) => isOdd)"
        class="text-xs text-warning"
        v-text="$t('docx_to_epub.contents_pages_odd_hint')"
      />
      <p
        v-if="contentsPages.some(({ isPartial }) => isPartial)"
        class="text-xs text-warning"
        v-text="$t('docx_to_epub.contents_pages_partial')"
      />
      <URadioGroup
        :model-value="choices.dropContentsPages === undefined ? undefined : choices.dropContentsPages ? 'drop' : 'keep'"
        :items="contentsPagesItems"
        :disabled="disabled"
        orientation="horizontal"
        :ui="{ fieldset: 'flex-wrap', wrapper: 'w-auto' }"
        :aria-label="contentsTitle"
        @update:model-value="choices = { ...choices, dropContentsPages: $event === 'drop' }"
      />
    </div>

    <div
      v-if="possibleCaptions.length"
      class="flex flex-col gap-2"
    >
      <p
        class="text-sm font-medium"
        v-text="$t('docx_to_epub.captions_title', { n: possibleCaptions.length })"
      />
      <p
        class="text-xs text-muted"
        v-text="$t('docx_to_epub.captions_hint')"
      />
      <ul class="border border-default rounded-lg divide-y divide-default max-h-80 overflow-y-auto bg-default">
        <li
          v-for="line in possibleCaptions"
          :key="line.paragraph"
          class="px-3 py-2"
        >
          <UCheckbox
            :model-value="isCaption(line)"
            :disabled="disabled"
            :label="line.text"
            :ui="{ label: 'break-words' }"
            @update:model-value="toggleCaption(line, $event === true)"
          />
        </li>
      </ul>
    </div>

    <DocxToEpubTypedNotes
      v-if="pairedNotes.length"
      :key="pairedNotes.map(({ paragraph }) => paragraph).join()"
      :model-value="choices.typedNotes"
      :groups="pairedNotes"
      :disabled="disabled"
      @update:model-value="choices = { ...choices, typedNotes: $event }"
    />

    <div
      v-if="placedBreaks.length"
      class="flex flex-col gap-2"
    >
      <p
        class="text-sm font-medium"
        v-text="$t('docx_to_epub.page_breaks_title', { n: placedBreaks.length })"
      />
      <p
        class="text-xs text-muted"
        v-text="$t('docx_to_epub.page_breaks_hint')"
      />
      <ul class="px-3 py-2 border border-default rounded-lg max-h-40 overflow-y-auto bg-default text-xs text-muted">
        <li
          v-for="place in placedBreaks"
          :key="place.paragraph"
          class="break-words"
          v-text="$t('docx_to_epub.page_breaks_place', { chapter: place.chapter, text: place.text })"
        />
      </ul>
      <URadioGroup
        :model-value="choices.pageBreaks"
        :items="pageBreakItems"
        :disabled="disabled"
        orientation="horizontal"
        :ui="{ fieldset: 'flex-wrap', wrapper: 'w-auto' }"
        :aria-label="$t('docx_to_epub.page_breaks_title', { n: placedBreaks.length })"
        @update:model-value="choices = { ...choices, pageBreaks: $event as PageBreakMode }"
      />
    </div>

    <div
      v-if="blankLines.length"
      class="flex flex-col gap-2"
    >
      <p
        class="text-sm font-medium"
        v-text="$t('docx_to_epub.scene_breaks_title', { n: blankLines.length })"
      />
      <p
        class="text-xs text-muted"
        v-text="$t(keepsBlankSpace ? 'indd_to_epub.scene_breaks_hint' : 'docx_to_epub.scene_breaks_hint')"
      />
      <URadioGroup
        :model-value="choices.sceneBreaks === undefined ? undefined : choices.sceneBreaks.length ? 'keep' : 'drop'"
        :items="sceneBreakItems"
        :disabled="disabled"
        orientation="horizontal"
        :ui="{ fieldset: 'flex-wrap', wrapper: 'w-auto' }"
        :aria-label="$t('docx_to_epub.scene_breaks_title', { n: blankLines.length })"
        @update:model-value="setSceneBreaks($event === 'keep' ? blankLines.map(({ paragraph }) => paragraph) : [])"
      />
      <ul
        v-if="choices.sceneBreaks?.length"
        class="border border-default rounded-lg divide-y divide-default max-h-80 overflow-y-auto bg-default"
      >
        <li
          v-for="line in blankLines"
          :key="line.paragraph"
          class="px-3 py-2"
        >
          <UCheckbox
            :model-value="choices.sceneBreaks.includes(line.paragraph)"
            :disabled="disabled"
            :label="$t('docx_to_epub.scene_breaks_place', { text: paragraphOpening(paragraphs, line.paragraph) })"
            @update:model-value="toggleSceneBreak(line.paragraph, $event === true)"
          />
        </li>
      </ul>
    </div>

    <div
      v-if="hasOpeners"
      class="flex flex-col gap-2"
    >
      <p
        class="text-sm font-medium"
        v-text="$t('indd_to_epub.openers_title')"
      />
      <p
        class="text-xs text-muted"
        v-text="$t('indd_to_epub.openers_hint')"
      />
      <URadioGroup
        :model-value="choices.hasTextOpeners ? 'text' : 'picture'"
        :items="openerItems"
        :disabled="disabled"
        orientation="horizontal"
        :ui="{ fieldset: 'flex-wrap', wrapper: 'w-auto' }"
        :aria-label="$t('indd_to_epub.openers_title')"
        @update:model-value="choices = { ...choices, hasTextOpeners: $event === 'text' }"
      />
    </div>

    <USwitch
      :model-value="choices.hasSpacing"
      :disabled="disabled"
      :label="$t('docx_to_epub.spacing_label')"
      :description="$t('docx_to_epub.spacing_hint')"
      @update:model-value="choices = { ...choices, hasSpacing: $event }"
    />

    <div
      v-if="isChanged"
      class="flex flex-wrap items-center gap-3"
    >
      <UButton
        icon="i-heroicons-arrow-path"
        :label="$t('docx_to_epub.choices_apply')"
        :loading="disabled"
        @click="emit('apply')"
      />
      <p
        class="text-xs text-muted"
        v-text="$t('docx_to_epub.choices_unapplied')"
      />
    </div>
  </section>
</template>

<script setup lang="ts">
import type { BlankLines, ContentsPage, PageBreak, PageBreakMode, ParaInfo, PossibleCaption, TypedNotes } from '@likecoin/docx-to-epub'
import type { BuildChoices } from '~/utils/docxToEpub'
import { contentsPageLines, paragraphOpening } from '~/utils/docxToEpub'

const { t: $t } = useI18n()

const choices = defineModel<BuildChoices>({ required: true })
// Only a Word manuscript has the optional ones.
const { blankLines, markedTitles = [], possibleCaptions = [], contentsPages = [], tabName = null, pageBreaks = [], typedNotes = [], paragraphs = [], keepsBlankSpace = false, hasOpeners = false } = defineProps<{
  blankLines: BlankLines[]
  markedTitles?: string[]
  possibleCaptions?: PossibleCaption[]
  contentsPages?: ContentsPage[]
  tabName?: string | null
  pageBreaks?: PageBreak[]
  typedNotes?: TypedNotes[]
  paragraphs?: ParaInfo[]
  /** Whether blank lines that are no scene breaks stay as space, as they do in a book from InDesign. */
  keepsBlankSpace?: boolean
  /** Whether pages designed around the title of a chapter can be kept as pictures, as in a book from InDesign. */
  hasOpeners?: boolean
  /** Whether the EPUB on show was made with other choices. */
  isChanged?: boolean
  disabled?: boolean
}>()
const emit = defineEmits<{ apply: [] }>()

const titleExamples = computed(() => markedTitles.slice(0, 3).join($t('docx_to_epub.list_separator')))
const titleMarkItems = computed(() => (['keep', 'strip'] as const).map(value => ({
  value, label: $t(`docx_to_epub.title_marks_${value}`),
})))
const contentsLines = computed(() => contentsPages.flatMap(({ lines }) => contentsPageLines(lines)))
// Word's own list is gone by itself, but the line above it may stay behind.
const isTitleOnly = computed(() => contentsPages.every(page => page.isTitleOnly))
const contentsTitle = computed(() => isTitleOnly.value
  ? $t('docx_to_epub.contents_title_left')
  : $t('docx_to_epub.contents_pages_title', { n: contentsLines.value.length }))
const contentsHint = computed(() => {
  if (isTitleOnly.value) return $t('docx_to_epub.contents_title_left_hint')
  return contentsPages.every(({ isTitleOnly, hasLinks }) => isTitleOnly || hasLinks)
    ? $t('docx_to_epub.contents_pages_hint_linked')
    : $t('docx_to_epub.contents_pages_hint')
})
const contentsPagesItems = computed(() => (['keep', 'drop'] as const).map(value => ({
  value, label: $t(`docx_to_epub.contents_pages_${value}`),
})))
const placedBreaks = computed(() => pageBreaks.filter(({ isPlaced }) => isPlaced))
const pageBreakItems = computed(() => (['keep', 'star', 'drop'] as const).map(value => ({
  value, label: $t(`docx_to_epub.page_breaks_${value}`),
})))
// The report says what is wrong with the rest, which are never converted.
const pairedNotes = computed(() => typedNotes.filter(({ problems }) => !problems.length))
const sceneBreakItems = computed(() => (['drop', 'keep'] as const).map(value => ({
  value, label: $t(keepsBlankSpace && value === 'drop' ? 'indd_to_epub.scene_breaks_drop' : `docx_to_epub.scene_breaks_${value}`),
})))

const openerItems = computed(() => (['picture', 'text'] as const).map(value => ({
  value, label: $t(`indd_to_epub.openers_${value}`),
})))

// Text beside its picture is a caption unless the author says no, a line under one only if they say so.
const isCaption = ({ paragraph, isTaken }: PossibleCaption) =>
  isTaken ? !choices.value.notCaptions?.includes(paragraph) : choices.value.captions?.includes(paragraph) ?? false

function toggleCaption({ paragraph, isTaken }: PossibleCaption, isTicked: boolean) {
  const key = isTaken ? 'notCaptions' : 'captions'
  const others = (choices.value[key] ?? []).filter(index => index !== paragraph)
  const indexes = isTicked === isTaken ? others : [...others, paragraph]
  choices.value = { ...choices.value, [key]: indexes.length ? indexes : undefined }
}

function setSceneBreaks(sceneBreaks: number[]) {
  choices.value = { ...choices.value, sceneBreaks }
}

function toggleSceneBreak(paragraph: number, isKept: boolean) {
  const others = (choices.value.sceneBreaks ?? []).filter(index => index !== paragraph)
  setSceneBreaks(isKept ? [...others, paragraph] : others)
}
</script>
