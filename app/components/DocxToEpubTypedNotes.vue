<template>
  <div class="flex flex-col gap-2">
    <p
      class="text-sm font-medium"
      v-text="title"
    />
    <p
      class="text-xs text-muted"
      v-text="$t('docx_to_epub.typed_notes_hint')"
    />
    <URadioGroup
      :model-value="chosen === undefined ? undefined : isConverting ? 'convert' : 'keep'"
      :items="items"
      :disabled="disabled"
      orientation="horizontal"
      :aria-label="title"
      @update:model-value="setConverting($event === 'convert')"
    />
    <ul class="border border-default rounded-lg divide-y divide-default max-h-96 overflow-y-auto bg-default">
      <li
        v-for="group in groups"
        :key="group.paragraph"
        class="flex flex-col gap-2 px-3 py-3"
      >
        <p class="flex flex-wrap items-center gap-2 text-sm font-medium">
          <span v-text="group.chapter || $t('docx_to_epub.typed_notes_no_chapter')" />
          <UBadge
            v-if="isConverting"
            :color="isWhole(group) ? 'success' : 'warning'"
            variant="subtle"
            size="sm"
            :label="$t(`docx_to_epub.typed_notes_${isWhole(group) ? 'whole' : 'skipped'}`)"
          />
        </p>
        <UCheckbox
          v-for="mark in group.marks"
          :key="mark.n"
          :model-value="ticked.has(pairKey(group, mark.n))"
          :disabled="disabled || !isConverting"
          :ui="{ label: 'break-words', description: 'break-words' }"
          @update:model-value="toggle(group, mark.n, $event === true)"
        >
          <template #label>
            <span v-text="mark.before" /><mark
              class="px-0.5 rounded bg-warning/30 text-inherit"
              v-text="mark.mark"
            /><span v-text="mark.after" />
          </template>
          <template #description>
            <span v-text="noteText(group, mark.n)" />
          </template>
        </UCheckbox>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import type { TypedNotes } from '@likecoin/docx-to-epub'

const { t: $t } = useI18n()

/** The notes to convert, by the paragraph that heads them; unset until the author answers. */
const chosen = defineModel<number[]>()
const { groups } = defineProps<{ groups: TypedNotes[], disabled?: boolean }>()

const pairKey = ({ paragraph }: TypedNotes, n: number) => `${paragraph}:${n}`
const pairsOf = (group: TypedNotes) => group.marks.map(({ n }) => pairKey(group, n))
// Bare digits against a word may be a count, so the author has to look at each.
const ticked = ref(new Set(groups.filter(group => chosen.value?.includes(group.paragraph) ?? group.isSure).flatMap(pairsOf)))
const isConverting = ref(!!chosen.value?.length)

const title = computed(() => $t('docx_to_epub.typed_notes_title', { n: groups.length }))
const items = computed(() => (['keep', 'convert'] as const).map(value => ({
  value, label: $t(`docx_to_epub.typed_notes_${value}`),
})))

const isWhole = (group: TypedNotes) => pairsOf(group).every(key => ticked.value.has(key))
const noteText = (group: TypedNotes, n: number) => group.notes.find(note => note.n === n)?.lines.join(' ') ?? ''

// One pair left out would put the other numbers of its chapter out of step, so the whole chapter stays as typed.
function update() {
  chosen.value = isConverting.value ? groups.filter(isWhole).map(({ paragraph }) => paragraph) : []
}

function setConverting(value: boolean) {
  isConverting.value = value
  update()
}

function toggle(group: TypedNotes, n: number, isTicked: boolean) {
  const next = new Set(ticked.value)
  if (isTicked) next.add(pairKey(group, n))
  else next.delete(pairKey(group, n))
  ticked.value = next
  update()
}
</script>
