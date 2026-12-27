<template>
  <section class="flex flex-col gap-3">
    <h4
      class="font-semibold"
      v-text="$t('indd_to_epub.question_parts')"
    />
    <p
      class="text-sm text-muted"
      v-text="$t('indd_to_epub.question_parts_help')"
    />
    <ul class="border border-default rounded-lg divide-y divide-default max-h-96 overflow-y-auto">
      <li
        v-for="line in lines"
        :key="line.index"
        class="flex items-center gap-3 px-3 py-1.5 text-sm"
      >
        <div
          class="flex-1 min-w-0 flex items-baseline gap-2"
          :class="{ 'pl-4': line.isChapter }"
        >
          <span
            class="truncate"
            :class="{ 'font-medium': !line.isChapter }"
            v-text="line.text"
          />
          <span
            v-if="line.page"
            class="text-xs text-muted shrink-0"
            v-text="line.page"
          />
        </div>
        <UButton
          v-if="line.move"
          color="neutral"
          variant="ghost"
          size="xs"
          class="shrink-0"
          :label="$t(line.isChapter ? 'indd_to_epub.part_chapter_out' : 'indd_to_epub.part_into')"
          :aria-label="`${line.text} · ${$t(line.isChapter ? 'indd_to_epub.part_chapter_out' : 'indd_to_epub.part_into')}`"
          data-sentry-element="part-move"
          :disabled="disabled"
          @click="setRole(line.index, line.move)"
        />
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import type { PagesOfFiles } from '~/utils/inddFiles'
import { nameFilePages } from '~/utils/inddFiles'

const { t: $t } = useI18n()

const { questions, headings, places, disabled } = defineProps<{
  questions: ReturnType<typeof useInddQuestions>
  headings: ReturnType<typeof useHeadingReview>
  places: PagesOfFiles
  disabled?: boolean
}>()
const { parts, partsGiven, pageOf } = questions
const { setRole } = headings

const lines = computed(() => {
  const lineOf = ({ index, text }: { index: number, text: string }) => {
    const page = pageOf(index)
    return { index, text, page: page && nameFilePages($t('indd_to_epub.files_page', { page }), places) }
  }
  // What the book has for a part stays one with its last chapter gone.
  const isPart = (i: number) => !!parts.value[i] && (parts.value[i].chapters.length > 0 || partsGiven.value.has(parts.value[i].title.index))
  return parts.value.flatMap(({ title, chapters }, i) => [
    { ...lineOf(title), isChapter: false, move: isPart(i - 1) && !isPart(i) ? 'h2' as const : null },
    // Those after a chapter would go with it, so only the last of a part leaves it.
    ...chapters.map(chapter => ({ ...lineOf(chapter), isChapter: true, move: chapter === chapters.at(-1) ? 'h1' as const : null })),
  ])
})
</script>
