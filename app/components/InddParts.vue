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
          :label="line.label"
          :aria-label="`${line.text} · ${line.label}`"
          data-sentry-element="part-move"
          :disabled="disabled"
          @click="setRole(line.index, line.move)"
        />
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
const { t: $t } = useI18n()

const { questions, headings, disabled } = defineProps<{
  questions: ReturnType<typeof useInddQuestions>
  headings: ReturnType<typeof useHeadingReview>
  disabled?: boolean
}>()
const { parts, pageNameOf } = questions
const { setRole } = headings

const lines = computed(() => parts.value.map(({ title: { index, text }, isChapter, move }) => ({
  index, text, isChapter, move, page: pageNameOf(index), label: $t(isChapter ? 'indd_to_epub.part_chapter_out' : 'indd_to_epub.part_into'),
})))
</script>
