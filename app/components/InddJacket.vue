<template>
  <section class="flex flex-col gap-3">
    <h4
      class="font-semibold"
      v-text="$t('indd_to_epub.jacket_title')"
    />
    <p
      class="text-sm text-muted"
      v-text="$t('indd_to_epub.jacket_help')"
    />
    <div
      v-for="{ id, start, end, count } in rows"
      :key="id"
      class="flex flex-wrap items-center gap-3"
    >
      <UCheckbox
        :model-value="id in chosen"
        :label="start"
        :description="$t(end ? 'indd_to_epub.jacket_ends' : 'indd_to_epub.jacket_chars', { n: count, end })"
        :disabled="disabled"
        class="grow basis-64 min-w-0"
        @update:model-value="choose(id, $event === true ? null : undefined)"
      />
      <USelect
        v-if="id in chosen"
        :model-value="chosen[id] ?? undefined"
        :items="kinds"
        :placeholder="$t('indd_to_epub.jacket_choose')"
        :color="chosen[id] ? undefined : 'warning'"
        :highlight="!chosen[id]"
        :aria-label="$t('indd_to_epub.jacket_kind')"
        :disabled="disabled"
        class="w-40"
        @update:model-value="choose(id, $event as JacketKind)"
      />
    </div>
    <p
      v-if="unsaid.length"
      role="status"
      class="flex items-start gap-1.5 text-sm text-default"
    >
      <UIcon
        name="i-heroicons-exclamation-triangle"
        class="text-warning shrink-0 mt-0.5"
      />
      {{ $t('indd_to_epub.jacket_unsaid', { texts: unsaid.join($t('docx_to_epub.list_separator')) }) }}
    </p>
  </section>
</template>

<script setup lang="ts">
import type { JacketKind, JacketText } from '@likecoin/docx-to-epub/idml'

const { t: $t } = useI18n()
const { texts, disabled } = defineProps<{ texts: JacketText[], disabled?: boolean }>()
/** What each text that goes in is, by its id, null until it is said. */
const chosen = defineModel<Record<string, JacketKind | null>>({ required: true })

const START_CHARS = 40
const END_CHARS = 20
const NAME_CHARS = 20
const NOTED_CHARS = 12
const kinds = computed(() => (['endorsement', 'author', 'translator', 'reading', 'other'] as const).map(value => ({ value, label: $t(`indd_to_epub.jacket_${value}`) })))
const cut = (line: string) => line.length > START_CHARS ? `${line.slice(0, START_CHARS)}⋯⋯` : line
/** Its last lines where they name whoever says it, with what they are, or else the last of its words. */
function endOf(lines: string[]) {
  const last = lines.at(-1)!
  if (last.length > START_CHARS || /[。！？.!?」]$/.test(last)) { return last.length > END_CHARS ? `⋯⋯${last.slice(-END_CHARS)}` : last }
  const before = lines.at(-2) ?? ''
  return before && before.length <= NAME_CHARS && !/[。！？.!?，,]$/.test(before) ? `${before}\u3000${last}` : last
}
const rows = computed(() => texts.map(({ id, text }) => {
  const lines = text.split('\n').map(line => line.trim()).filter(Boolean)
  return { id, start: cut(lines.join(' ')), end: lines.length > 2 || text.length > START_CHARS * 2 ? endOf(lines) : '', count: text.replace(/\s/g, '').length }
}))

const unsaid = computed(() => rows.value.filter(({ id }) => chosen.value[id] === null).map(({ start }) => $t('indd_to_epub.jacket_quoted', { text: start.length > NOTED_CHARS ? `${start.slice(0, NOTED_CHARS)}⋯⋯` : start })))

function choose(id: string, kind: JacketKind | null | undefined) {
  const { [id]: _, ...others } = chosen.value
  chosen.value = kind !== undefined ? { ...others, [id]: kind } : others
}
</script>
