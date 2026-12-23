<template>
  <section class="flex flex-col gap-2">
    <h4
      class="font-bold"
      v-text="$t('docx_to_epub.outline_title', { n: entries.length })"
    />
    <ol class="flex flex-col border border-default rounded-lg divide-y divide-default max-h-96 overflow-y-auto text-sm">
      <li
        v-for="(entry, index) in entries"
        :key="`${entry.file}#${index}`"
        class="py-2 pr-3 truncate"
        :class="INDENTS[entry.level] ?? INDENTS[3]"
        v-text="entry.title"
      />
    </ol>
  </section>
</template>

<script setup lang="ts">
import type { OutlineEntry } from '@likecoin/docx-to-epub'

const { t: $t } = useI18n()

defineProps<{ entries: OutlineEntry[] }>()

const INDENTS: Record<number, string> = { 1: 'pl-3 font-medium', 2: 'pl-7', 3: 'pl-11 text-muted' }
</script>
