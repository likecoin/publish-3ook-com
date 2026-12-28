<template>
  <section
    ref="root"
    class="scroll-mt-40 flex flex-col gap-3 rounded-lg ring ring-default p-4"
  >
    <div>
      <h4
        class="font-semibold"
        v-text="$t('indd_to_epub.files_title')"
      />
      <p
        class="text-sm text-muted"
        v-text="$t(isWhole ? `indd_to_epub.files_description_whole${orders?.chosen ? `_${orders.chosen}` : ''}` : 'indd_to_epub.files_description')"
      />
    </div>

    <ol class="flex flex-col divide-y divide-default">
      <li
        v-for="(row, at) in rows"
        :key="keyOf(row.file)"
        class="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-2 py-3"
        :class="{ 'opacity-60': row.isLeftOut }"
      >
        <span
          class="w-6 text-right text-sm tabular-nums text-muted"
          v-text="row.isLeftOut ? '–' : placeOf(at)"
        />
        <div class="min-w-0">
          <p
            class="font-medium break-words"
            v-text="row.name"
          />
          <p
            class="text-xs text-muted"
            v-text="$t('indd_to_epub.files_pages', { pages: pageSpan(row.pages), n: row.pages.length })"
          />
        </div>
        <div class="flex items-center">
          <UButton
            v-for="button in buttonsOf(at)"
            :key="button.key"
            :data-sentry-element="button.key"
            :icon="button.icon"
            :aria-label="$t(`indd_to_epub.${button.label}`, { name: row.name })"
            :disabled="disabled || button.isOff"
            color="neutral"
            variant="ghost"
            size="sm"
            @click="button.onClick"
          />
        </div>
        <div
          v-if="!row.isLeftOut"
          class="col-start-2 col-span-2 flex flex-wrap items-center gap-2"
        >
          <span
            class="text-xs text-muted"
            v-text="$t(isWhole ? 'indd_to_epub.files_range' : 'indd_to_epub.files_pdf')"
          />
          <InddPageRange
            v-if="isWhole"
            :key="files.refusals.value.get(row.file) ?? 0"
            :range="row.pageRange ?? null"
            :name="row.name"
            :count="files.whole.value?.count ?? 0"
            :disabled="disabled"
            @change="emit('range', at, $event)"
            @mistyped="files.setMistyped(row.file, $event)"
          />
          <USelect
            v-else
            :model-value="row.pdfFile ? keyOf(row.pdfFile) : undefined"
            :items="pdfs.map(file => ({ label: file.name, value: keyOf(file) }))"
            :placeholder="$t('indd_to_epub.files_pdf_none')"
            :aria-label="$t('indd_to_epub.files_pdf_of', { name: row.name })"
            :disabled="disabled"
            data-sentry-element="choose-pdf"
            size="sm"
            class="min-w-0 max-w-full w-64"
            @update:model-value="choosePdf(at, $event)"
          />
          <UBadge
            v-if="isWhole ? row.pageRange : row.pdfFile"
            :color="isAlike(row.likeness) ? 'success' : row.likeness === null ? 'neutral' : 'warning'"
            variant="subtle"
            :label="$t(isAlike(row.likeness) ? 'indd_to_epub.files_alike' : row.likeness === null ? 'indd_to_epub.files_unproved' : 'indd_to_epub.files_unlike')"
          />
        </div>
        <p
          v-else
          class="col-start-2 col-span-2 text-xs"
          v-text="$t(row.isCover ? 'indd_to_epub.files_cover' : 'indd_to_epub.files_left_out')"
        />
      </li>
    </ol>

    <InddWholePdf
      v-if="isWhole"
      :files="files"
      :disabled="disabled"
    />
    <UAlert
      v-if="blocking.length"
      color="error"
      variant="subtle"
      icon="i-heroicons-x-circle"
      :title="$t('indd_to_epub.files_blocked')"
      :description="blocking.join('\n')"
      :ui="{ title: 'text-highlighted', description: 'whitespace-pre-line break-words text-default' }"
      role="alert"
    />
    <UAlert
      v-if="warnings.length"
      color="warning"
      variant="subtle"
      icon="i-heroicons-exclamation-triangle"
      :title="$t('indd_to_epub.files_look')"
      :description="warnings.join('\n')"
      :ui="{ title: 'text-highlighted', description: 'whitespace-pre-line break-words text-default' }"
      role="status"
    />
  </section>
</template>

<script setup lang="ts">
import type { PageRange } from '~/utils/inddRanges'
import type { FileNote } from '~/utils/inddFiles'
import { BLOCKING_PROBLEMS, UNLIKE, pageSpan } from '~/utils/inddFiles'

const { files, pdfs, disabled } = defineProps<{ files: ReturnType<typeof useInddFiles>, pdfs: File[], disabled?: boolean }>()
const emit = defineEmits<{ pair: [at: number, file: File], range: [at: number, range: PageRange] }>()
const { rows, notes, move, change, isWhole, orders } = files
const { t: $t } = useI18n()

// Below the fields, which grow with the files in them.
const root = useTemplateRef('root')
onMounted(() => { root.value?.scrollIntoView({ behavior: 'smooth', block: 'start' }) })

// Files go by numbers of their own, so that no name reaches a record of errors.
const keys = new WeakMap<File, string>()
let last = 0
function keyOf(file: File) {
  if (!keys.has(file)) { keys.set(file, `file-${last += 1}`) }
  return keys.get(file)!
}

const placeOf = (at: number) => rows.value.slice(0, at + 1).filter(({ isLeftOut }) => !isLeftOut).length
const isAlike = (likeness: number | null) => likeness !== null && likeness >= UNLIKE

const buttonsOf = (at: number) => [
  { key: 'move-up', icon: 'i-heroicons-arrow-up', label: 'files_up', isOff: at === 0, onClick: () => move(at, at - 1) },
  { key: 'move-down', icon: 'i-heroicons-arrow-down', label: 'files_down', isOff: at === rows.value.length - 1, onClick: () => move(at, at + 1) },
  rows.value[at]!.isLeftOut
    ? { key: 'put-back', icon: 'i-heroicons-plus', label: 'files_put_back', isOff: false, onClick: () => change(at, { isLeftOut: false }) }
    : { key: 'leave-out', icon: 'i-heroicons-x-mark', label: 'files_leave_out', isOff: false, onClick: () => change(at, { isLeftOut: true }) },
]

function choosePdf(at: number, key: string | undefined) {
  const file = pdfs.find(one => keyOf(one) === key)
  if (file) { emit('pair', at, file) }
}

const said = ({ problem, name, other = '' }: FileNote) => $t(`indd_to_epub.files_note_${problem.replaceAll('-', '_')}`, { name, other })
const blocking = computed(() => [
  ...notes.value.filter(({ problem }) => BLOCKING_PROBLEMS.has(problem)).map(said),
  ...files.unusedOf(pdfs).map(({ name }) => $t('indd_to_epub.files_note_unused_pdf', { name })),
])
const warnings = computed(() => notes.value.filter(({ problem }) => !BLOCKING_PROBLEMS.has(problem)).map(said))
</script>
