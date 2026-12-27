<template>
  <section class="flex flex-col gap-3">
    <UFormField
      :label="$t('indd_to_epub.title_search')"
      :help="$t('indd_to_epub.title_search_help')"
    >
      <UInput
        v-model="words"
        class="w-full sm:max-w-md"
        icon="i-heroicons-magnifying-glass"
        :placeholder="$t('indd_to_epub.title_search_placeholder')"
        :disabled="disabled"
        data-sentry-element="title-search"
      />
    </UFormField>
    <p
      v-if="words.trim() && !found.length"
      class="text-sm text-muted"
      role="status"
      v-text="$t('indd_to_epub.title_search_none')"
    />
    <ul
      v-else-if="found.length"
      class="border border-default rounded-lg divide-y divide-default"
    >
      <li
        v-for="{ index, text } in found.slice(0, LINES_SHOWN)"
        :key="index"
        class="flex items-center gap-3 px-3 py-2 text-sm"
      >
        <div class="flex-1 min-w-0">
          <p
            class="line-clamp-2 break-words"
            v-text="text"
          />
          <p
            v-if="pageNameOf(index)"
            class="text-xs text-muted"
            v-text="pageNameOf(index)"
          />
        </div>
        <UButton
          color="neutral"
          variant="outline"
          size="xs"
          class="shrink-0"
          :label="$t('indd_to_epub.title_search_add')"
          :aria-label="`${$t('indd_to_epub.title_search_add')} · ${text.slice(0, NAME_CHARS)}`"
          :disabled="disabled"
          data-sentry-element="title-add"
          @click="headings.addTitle(index)"
        />
      </li>
      <li
        v-if="found.length > LINES_SHOWN"
        class="px-3 py-2 text-xs text-muted"
        v-text="$t('indd_to_epub.title_search_more', { n: found.length - LINES_SHOWN })"
      />
    </ul>
  </section>
</template>

<script setup lang="ts">
const { t: $t } = useI18n()

const { headings, pageNameOf, disabled } = defineProps<{
  headings: ReturnType<typeof useHeadingReview>
  pageNameOf: (index: number) => string | null
  disabled?: boolean
}>()

const LINES_SHOWN = 20
const NAME_CHARS = 30
const words = ref('')
const found = computed(() => headings.search(words.value))
</script>
