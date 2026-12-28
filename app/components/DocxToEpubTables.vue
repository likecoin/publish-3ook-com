<template>
  <section class="flex flex-col gap-4 p-4 rounded-lg bg-elevated/50 ring ring-default">
    <div class="flex flex-col gap-1">
      <h4
        class="font-bold"
        v-text="$t('docx_to_epub.tables_title', { n: tables.length })"
      />
      <p
        class="text-sm"
        v-text="$t('docx_to_epub.tables_hint')"
      />
      <ul class="ps-5 list-disc text-xs text-muted">
        <li
          v-for="key in PDF_WAYS"
          :key="key"
          v-text="$t(`docx_to_epub.${key}`)"
        />
      </ul>
    </div>

    <UFormField
      :label="$t('docx_to_epub.tables_pdf_label')"
      :error="error || undefined"
      :ui="{ error: 'whitespace-pre-line break-words' }"
    >
      <UFileUpload
        :model-value="isMultiple ? files : files[0] ?? null"
        accept=".pdf,application/pdf"
        :disabled="disabled"
        icon="i-heroicons-document-arrow-up"
        layout="list"
        reset
        :multiple="isMultiple"
        :label="$t('docx_to_epub.tables_pdf_drop')"
        :description="isMultiple ? $t('docx_to_epub.tables_pdf_hint_multiple', { privacy }) : privacy"
        class="w-full min-h-32"
        @update:model-value="emit('select', latestByName([$event ?? []].flat()))"
      />
    </UFormField>

    <ul class="border border-default rounded-lg divide-y divide-default bg-default">
      <li
        v-for="table in tables"
        :key="table.paragraph"
        class="flex flex-col gap-2 px-3 py-3"
      >
        <p class="flex flex-wrap items-center gap-2 text-sm font-medium break-words">
          <span v-text="$t('docx_to_epub.tables_name', { n: table.number, text: table.opening })" />
          <UBadge
            :color="table.shownAs ? 'success' : 'error'"
            variant="subtle"
            size="sm"
            :label="$t(`docx_to_epub.tables_shown_${table.shownAs ?? 'none'}`)"
          />
        </p>
        <details
          v-if="pictures.get(table.number)?.length"
          :open="tables.length <= OPEN_TABLES_MAX"
        >
          <summary
            class="text-xs text-muted cursor-pointer"
            v-text="$t('docx_to_epub.tables_pictures', { n: pictures.get(table.number)!.length })"
          />
          <img
            v-for="picture in pictures.get(table.number)"
            :key="picture.url"
            :src="picture.url"
            :alt="picture.alt"
            class="mt-2 max-w-full ring ring-default"
          >
        </details>
        <!-- Only for a table no PDF gives, as a picture shows it just as its author set it. -->
        <template v-if="table.shownAs !== 'pictures'">
          <UCheckbox
            v-if="table.rowsProblem === null"
            :model-value="chosen?.includes(table.paragraph) ?? false"
            :disabled="disabled"
            :label="$t('docx_to_epub.tables_as_rows')"
            :description="cautionOf(table)"
            @update:model-value="toggle(table.paragraph, $event === true)"
          />
          <p
            v-else
            class="text-xs text-muted"
            v-text="$t('docx_to_epub.tables_no_rows')"
          />
        </template>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import type { TableCapture, TableInfo } from '@likecoin/docx-to-epub'

const { t: $t } = useI18n()

/** The tables to set as lines of text, by their first paragraph; unset while none is ticked. */
const chosen = defineModel<number[]>()
const { tables, capture, files, error = '' } = defineProps<{
  tables: TableInfo[]
  capture: TableCapture | null
  files: File[]
  error?: string
  /** Whether the book came as several Word files, each with a PDF of its own. */
  isMultiple?: boolean
  disabled?: boolean
}>()
const emit = defineEmits<{ select: [files: File[]] }>()

const { isAvailable } = useDocxReviewAvailability()
const privacy = computed(() => $t(`docx_to_epub.tables_pdf_privacy${isAvailable.value ? '_review' : ''}`))

const PDF_WAYS = ['tables_pdf_word', 'tables_pdf_mac', 'tables_pdf_docs', 'tables_pdf_as_saved'] as const
const LONG_ROWS = 20
const OPEN_TABLES_MAX = 5

const pictures = shallowRef(new Map<number, { url: string, alt: string }[]>())
function release() {
  for (const { url } of [...pictures.value.values()].flat()) { URL.revokeObjectURL(url) }
}
watch(() => capture, (next) => {
  release()
  pictures.value = new Map(next?.tables.map(table => [table.number, table.pictures.map(({ data, mediaType, alt }) => ({
    url: URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: mediaType })), alt,
  }))]))
}, { immediate: true })
onScopeDispose(release)

function cautionOf({ rows, isShaded }: TableInfo) {
  return [
    $t('docx_to_epub.tables_as_rows_hint'),
    rows > LONG_ROWS && $t('docx_to_epub.tables_as_rows_long', { n: rows }),
    isShaded && $t('docx_to_epub.tables_as_rows_shaded'),
  ].filter(Boolean).join('')
}

function toggle(paragraph: number, isTicked: boolean) {
  const others = (chosen.value ?? []).filter(index => index !== paragraph)
  const next = isTicked ? [...others, paragraph] : others
  chosen.value = next.length ? next : undefined
}
</script>
