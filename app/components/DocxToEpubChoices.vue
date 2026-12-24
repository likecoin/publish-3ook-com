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
        :aria-label="$t('docx_to_epub.title_marks_title', { n: markedTitles.length })"
        @update:model-value="choices = { ...choices, stripTitleMarks: $event === 'strip' }"
      />
    </div>

    <div
      v-if="contentsPages.length"
      class="flex flex-col gap-2"
    >
      <p
        class="text-sm font-medium"
        v-text="$t('docx_to_epub.contents_pages_title', { n: contentsLines.length })"
      />
      <p
        class="text-xs text-muted"
        v-text="$t('docx_to_epub.contents_pages_hint')"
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
        :aria-label="$t('docx_to_epub.contents_pages_title', { n: contentsLines.length })"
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
            :model-value="choices.captions?.includes(line.paragraph) ?? false"
            :disabled="disabled"
            :label="line.text"
            :ui="{ label: 'break-words' }"
            @update:model-value="toggleCaption(line.paragraph, $event === true)"
          />
        </li>
      </ul>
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
        v-text="$t('docx_to_epub.scene_breaks_hint')"
      />
      <URadioGroup
        :model-value="choices.sceneBreaks === undefined ? undefined : choices.sceneBreaks.length ? 'keep' : 'drop'"
        :items="sceneBreakItems"
        :disabled="disabled"
        orientation="horizontal"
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
import type { BlankLines, ContentsPage, ParaInfo, PossibleCaption } from '@likecoin/docx-to-epub'
import type { BuildChoices } from '~/utils/docxToEpub'
import { contentsPageLines, paragraphOpening } from '~/utils/docxToEpub'

const { t: $t } = useI18n()

const choices = defineModel<BuildChoices>({ required: true })
const { blankLines, markedTitles, possibleCaptions, contentsPages, paragraphs = [] } = defineProps<{
  blankLines: BlankLines[]
  markedTitles: string[]
  possibleCaptions: PossibleCaption[]
  contentsPages: ContentsPage[]
  paragraphs?: ParaInfo[]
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
const contentsPagesItems = computed(() => (['keep', 'drop'] as const).map(value => ({
  value, label: $t(`docx_to_epub.contents_pages_${value}`),
})))
const sceneBreakItems = computed(() => (['drop', 'keep'] as const).map(value => ({
  value, label: $t(`docx_to_epub.scene_breaks_${value}`),
})))

function toggleCaption(paragraph: number, isCaption: boolean) {
  const others = (choices.value.captions ?? []).filter(index => index !== paragraph)
  const captions = isCaption ? [...others, paragraph] : others
  choices.value = { ...choices.value, captions: captions.length ? captions : undefined }
}

function setSceneBreaks(sceneBreaks: number[]) {
  choices.value = { ...choices.value, sceneBreaks }
}

function toggleSceneBreak(paragraph: number, isKept: boolean) {
  const others = (choices.value.sceneBreaks ?? []).filter(index => index !== paragraph)
  setSceneBreaks(isKept ? [...others, paragraph] : others)
}
</script>
