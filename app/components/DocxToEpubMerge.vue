<template>
  <section class="flex flex-col gap-2">
    <div class="flex flex-wrap items-center gap-2">
      <h4
        class="font-bold mr-auto"
        v-text="$t('docx_to_epub.merge_title', { n: includedCount })"
      />
      <UButton
        color="neutral"
        variant="outline"
        size="xs"
        icon="i-heroicons-trash"
        :label="$t('docx_to_epub.merge_clear')"
        :disabled="disabled"
        @click="emit('clear')"
      />
    </div>
    <p
      class="text-sm text-muted"
      v-text="$t('docx_to_epub.merge_hint')"
    />
    <UAlert
      v-if="warning"
      color="warning"
      variant="subtle"
      icon="i-heroicons-exclamation-triangle"
      :description="warning"
      :ui="{ description: 'whitespace-pre-line' }"
    />
    <ol class="border border-default rounded-lg divide-y divide-default max-h-[32rem] overflow-y-auto text-sm">
      <li
        v-for="(part, position) in parts"
        :key="part.index"
        class="flex items-center gap-3 px-3 py-2"
        :class="{ 'bg-elevated': draggedFrom === position }"
        :draggable="!disabled"
        @dragstart="onDragStart($event, position)"
        @dragenter.prevent="onDragEnter(position)"
        @dragover.prevent
        @drop.prevent
        @dragend="draggedFrom = null"
      >
        <UCheckbox
          :model-value="part.isIncluded"
          :disabled="disabled"
          :aria-label="$t('docx_to_epub.merge_include', { name: part.name })"
          @update:model-value="setIncluded(position, $event === true)"
        />
        <div
          class="min-w-0 grow"
          :class="{ 'opacity-50': !part.isIncluded }"
        >
          <p
            class="font-medium truncate"
            v-text="part.title"
          />
          <p
            class="text-xs text-muted truncate"
            v-text="part.name"
          />
        </div>
        <UBadge
          v-for="key in badgesOf(part)"
          :key="key"
          color="warning"
          variant="subtle"
          size="sm"
          class="shrink-0"
          :label="$t(`docx_to_epub.${key}`)"
        />
        <div class="flex shrink-0">
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-heroicons-chevron-up"
            :aria-label="$t('docx_to_epub.merge_up', { name: part.name })"
            :disabled="disabled || position === 0"
            @click="move(position, position - 1)"
          />
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-heroicons-chevron-down"
            :aria-label="$t('docx_to_epub.merge_down', { name: part.name })"
            :disabled="disabled || position === parts.length - 1"
            @click="move(position, position + 1)"
          />
        </div>
      </li>
    </ol>
  </section>
</template>

<script setup lang="ts">
import type { DocxPart } from '~/utils/docxToEpub'
import { moveItem } from '~/utils/docxToEpub'

const { t: $t } = useI18n()

const parts = defineModel<DocxPart[]>('parts', { required: true })
const props = defineProps<{ missing: string[], duplicates: string[], disabled?: boolean }>()
const emit = defineEmits<{ clear: [] }>()

const includedCount = computed(() => parts.value.filter(part => part.isIncluded).length)
const warning = computed(() => {
  const separator = $t('docx_to_epub.list_separator')
  return [
    props.missing.length && $t('docx_to_epub.merge_missing', { numbers: props.missing.join(separator) }),
    props.duplicates.length && $t('docx_to_epub.merge_duplicates', { numbers: props.duplicates.join(separator) }),
  ].filter(Boolean).join('\n')
})

function badgesOf(part: DocxPart) {
  return [
    part.isOutline && 'merge_outline',
    part.isUnplaced && 'merge_unplaced',
    part.titleFrom === 'name' && 'merge_named',
  ].filter(key => key !== false)
}

function setIncluded(position: number, isIncluded: boolean) {
  parts.value = parts.value.map((part, i) => (i === position ? { ...part, isIncluded } : part))
}

function move(from: number, to: number) {
  parts.value = moveItem(parts.value, from, to)
}

const draggedFrom = ref<number | null>(null)

function onDragStart(event: DragEvent, position: number) {
  draggedFrom.value = position
  // Firefox starts no drag without data.
  event.dataTransfer?.setData('text/plain', '')
}

function onDragEnter(position: number) {
  if (draggedFrom.value === null || draggedFrom.value === position) { return }
  move(draggedFrom.value, position)
  draggedFrom.value = position
}
</script>
