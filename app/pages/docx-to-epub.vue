<template>
  <PageContainer>
    <PageHeader :title="$t('docx_to_epub.page_title')">
      <!-- Desktop only: at 390px the title and two buttons crowd the bar,
         so phones get the same buttons in each card's footer. -->
      <template #right>
        <div class="hidden sm:flex items-center gap-2">
          <UButton
            v-if="step > 1"
            v-bind="backButton"
          />
          <UButton
            v-if="step < 4"
            v-bind="nextButton"
          />
        </div>
      </template>
    </PageHeader>

    <div class="sticky top-16 z-[9] bg-default border-b border-default">
      <UStepper
        :model-value="step - 1"
        :items="steps"
        :linear="false"
        :disabled="isBusy"
        class="w-full max-w-5xl mx-auto px-4 py-3"
        @update:model-value="goToStep"
      />
    </div>

    <PageBody class="flex flex-col items-stretch grow">
      <UCard
        class="w-full max-w-5xl mx-auto"
        :ui="{ body: 'flex flex-col gap-6' }"
      >
        <template #header>
          <h3
            class="font-bold"
            v-text="cardTitle"
          />
        </template>

        <p
          v-if="progress"
          class="flex items-center gap-2 text-sm text-muted"
          role="status"
        >
          <UIcon
            name="i-heroicons-arrow-path"
            class="animate-spin shrink-0"
          />
          <span v-text="progress" />
        </p>

        <!-- ① 上載 -->
        <template v-if="step === 1">
          <div class="grid sm:grid-cols-2 gap-4">
            <UFormField
              :label="$t('docx_to_epub.docx_label')"
              :error="docxError || undefined"
              :ui="{ error: 'whitespace-pre-line break-words' }"
              required
            >
              <UFileUpload
                v-model="docxModel"
                :accept="DOCX_ACCEPT"
                :disabled="isBusy"
                icon="i-heroicons-document-arrow-up"
                layout="list"
                multiple
                reset
                :preview="files.length < 2"
                :label="$t('docx_to_epub.docx_drop')"
                :description="$t('docx_to_epub.docx_hint')"
                class="w-full min-h-40"
              />
              <p
                v-if="replacedNotice"
                class="mt-2 text-sm text-warning break-words"
                role="status"
                v-text="replacedNotice"
              />
              <UButton
                v-if="files.length && rejected.length"
                class="mt-2"
                color="neutral"
                variant="outline"
                size="sm"
                :label="$t('docx_to_epub.docx_leave_out')"
                :disabled="isBusy"
                @click="rejected = []"
              />
            </UFormField>
            <UFormField
              :label="$t('docx_to_epub.cover_label')"
              :error="coverError || undefined"
              required
            >
              <UFileUpload
                v-model="coverModel"
                :accept="COVER_ACCEPT"
                :disabled="isBusy"
                icon="i-heroicons-photo"
                :label="$t('docx_to_epub.cover_drop')"
                :description="$t('docx_to_epub.cover_hint')"
                class="w-full min-h-40"
              />
            </UFormField>
          </div>

          <DocxToEpubMerge
            v-if="parts.length"
            v-model:parts="parts"
            :missing="mergeGaps.missing"
            :duplicates="mergeGaps.duplicates"
            :disabled="isBusy"
            @clear="docxModel = []"
          />

          <div class="grid sm:grid-cols-2 gap-4">
            <UFormField
              :label="$t('docx_to_epub.title_label')"
              required
            >
              <UInput
                v-model="meta.title"
                :disabled="isBusy"
                class="w-full"
              />
            </UFormField>
            <UFormField
              :label="$t('docx_to_epub.author_label')"
              required
            >
              <UInput
                v-model="meta.author"
                :disabled="isBusy"
                class="w-full"
              />
            </UFormField>
          </div>

          <UCollapsible>
            <UButton
              color="neutral"
              variant="ghost"
              trailing-icon="i-heroicons-chevron-down"
              class="self-start"
            >
              {{ $t('docx_to_epub.optional_meta') }}
              <span
                class="text-xs text-muted font-normal"
                v-text="$t('docx_to_epub.optional_meta_hint')"
              />
            </UButton>
            <template #content>
              <div class="grid sm:grid-cols-2 gap-4 pt-4">
                <UFormField :label="$t('docx_to_epub.publisher_label')">
                  <UInput
                    v-model="meta.publisher"
                    :disabled="isBusy"
                    class="w-full"
                  />
                </UFormField>
                <UFormField :label="$t('docx_to_epub.language_label')">
                  <USelect
                    v-model="meta.lang"
                    :disabled="isBusy"
                    :items="LANGUAGE_ITEMS"
                    class="w-full"
                  />
                </UFormField>
                <UFormField label="ISBN">
                  <UInput
                    v-model="meta.isbn"
                    :disabled="isBusy"
                    class="w-full"
                  />
                </UFormField>
                <UFormField
                  :label="$t('docx_to_epub.description_label')"
                  class="sm:col-span-2"
                >
                  <UTextarea
                    v-model="meta.description"
                    :disabled="isBusy"
                    :rows="3"
                    class="w-full"
                  />
                </UFormField>
              </div>
            </template>
          </UCollapsible>

          <UAlert
            color="neutral"
            variant="subtle"
            icon="i-heroicons-information-circle"
            :description="$t('docx_to_epub.ai_note')"
          />

          <div class="rounded-lg bg-elevated/50 ring ring-default p-4 text-sm">
            <p class="flex items-center gap-1.5 font-semibold">
              <UIcon
                name="i-heroicons-document-text"
                class="text-primary"
              />
              {{ $t('docx_to_epub.requirements_title') }}
            </p>
            <ul class="mt-2 flex flex-col gap-1.5">
              <li
                v-for="key in REQUIREMENT_KEYS"
                :key="key"
                class="flex items-start gap-2"
              >
                <UIcon
                  name="i-heroicons-check-circle"
                  class="text-primary shrink-0 mt-0.5"
                />
                <span v-text="$t(`docx_to_epub.${key}`)" />
              </li>
            </ul>
          </div>
        </template>

        <!-- ② 確認章名 -->
        <template v-else-if="step === 2">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-3">
              <span
                class="text-sm"
                v-text="$t('docx_to_epub.split_level')"
              />
              <UTabs
                v-model="splitLevel"
                :items="splitLevelItems"
                :content="false"
                variant="pill"
                size="sm"
              />
            </div>
            <UButton
              color="neutral"
              variant="outline"
              icon="i-heroicons-arrow-path"
              :label="$t('docx_to_epub.ai_recheck')"
              :disabled="isBusy"
              @click="runAi({ isFull: true })"
            />
          </div>

          <div
            v-if="analysis?.captionAlts.length"
            class="flex flex-col gap-3 p-4 rounded-lg bg-warning/10 ring ring-warning/25"
          >
            <div>
              <p
                class="text-sm font-medium"
                v-text="$t('docx_to_epub.alt_captions_title', { n: analysis.captionAlts.length })"
              />
              <p
                class="mt-1 text-xs text-muted break-words"
                v-text="$t('docx_to_epub.alt_captions_examples', { text: altExamples })"
              />
            </div>
            <URadioGroup
              :model-value="altCaptions === undefined ? undefined : altCaptions ? 'show' : 'hide'"
              :items="altCaptionItems"
              :disabled="isBusy"
              orientation="horizontal"
              :aria-label="$t('docx_to_epub.alt_captions_title', { n: analysis.captionAlts.length })"
              @update:model-value="altCaptions = $event === 'show'"
            />
          </div>
          <UAlert
            v-if="gaps.length"
            color="warning"
            variant="subtle"
            icon="i-heroicons-exclamation-triangle"
            :title="$t('docx_to_epub.gaps_title', { n: gaps.length })"
            :description="gapsDescription"
            :ui="{ description: 'whitespace-pre-line' }"
          />
          <UAlert
            v-if="suggestedSplitLevel === 2"
            :color="splitLevel === 2 ? 'neutral' : 'warning'"
            variant="subtle"
            icon="i-heroicons-information-circle"
            :title="$t(`docx_to_epub.only_h2_split_${splitLevel}`)"
          />
          <UAlert
            v-else-if="articleCount && splitLevel === 1"
            color="neutral"
            variant="subtle"
            icon="i-heroicons-information-circle"
            :title="$t('docx_to_epub.articles_split', { n: articleCount })"
          />
          <UAlert
            v-if="aiFailure === 'permission'"
            color="warning"
            variant="subtle"
            icon="i-heroicons-lock-closed"
            :title="$t('docx_to_epub.ai_permission')"
            :actions="[{
              label: $t('docx_to_epub.ai_permission_action'),
              color: 'neutral',
              variant: 'solid',
              loading: isAuthenticating,
              onClick: () => resumeAiAfter(upgradeSessionPermissions),
            }]"
          />
          <UAlert
            v-else-if="aiFailure === 'quota'"
            color="neutral"
            variant="subtle"
            icon="i-heroicons-clock"
            :title="$t('docx_to_epub.ai_quota')"
            :description="aiFallback"
            :actions="resumeActions"
          />
          <UAlert
            v-else-if="aiFailure === 'failed'"
            color="error"
            variant="subtle"
            icon="i-heroicons-exclamation-circle"
            :title="$t('docx_to_epub.ai_failed')"
            :description="aiFallback"
            :actions="resumeActions"
          />
          <UAlert
            v-else-if="aiNotice"
            color="warning"
            variant="subtle"
            icon="i-heroicons-exclamation-triangle"
            :title="aiNotice.title"
            :description="aiNotice.description"
          />

          <div
            v-if="rows.length"
            class="border border-default rounded-lg divide-y divide-default"
          >
            <div class="flex items-center gap-3 px-3 py-2 bg-elevated/50 text-xs text-muted">
              <UCheckbox
                :model-value="allChecked"
                :disabled="isBusy"
                :aria-label="$t('docx_to_epub.select_all')"
                @update:model-value="setAll($event === true)"
              />
              <span
                class="flex-1"
                v-text="$t('docx_to_epub.column_heading')"
              />
              <span
                class="w-20"
                v-text="$t('docx_to_epub.column_level')"
              />
              <span
                class="w-20 hidden sm:block"
                v-text="$t('docx_to_epub.column_source')"
              />
            </div>
            <div
              v-for="row in listedRows"
              :key="row.index"
              class="flex items-center gap-3 px-3 py-2 text-sm"
            >
              <UCheckbox
                :model-value="row.checked"
                :disabled="isBusy"
                :aria-label="row.text"
                @update:model-value="setRole(row.index, $event ? roleOfLevel(row.level) : 'body')"
              />
              <span
                class="flex-1 min-w-0 truncate"
                :class="[INDENTS[row.level], row.checked ? 'font-medium' : 'text-muted']"
                v-text="row.text"
              />
              <span
                v-if="row.suggestion"
                class="text-xs text-warning shrink-0"
                v-text="row.suggestion === 'body'
                  ? $t('docx_to_epub.ai_suggests_body')
                  : $t('docx_to_epub.ai_suggests_level', { level: row.suggestion.toUpperCase() })"
              />
              <USelect
                :model-value="row.level"
                :items="LEVEL_ITEMS"
                :disabled="isBusy"
                :aria-label="`${row.text} · ${$t('docx_to_epub.column_level')}`"
                size="sm"
                class="w-20"
                @update:model-value="setRole(row.index, roleOfLevel($event as 1 | 2 | 3))"
              />
              <UBadge
                :color="row.source === 'word' ? 'neutral' : 'primary'"
                variant="subtle"
                size="sm"
                class="w-20 justify-center hidden sm:inline-flex"
                :label="$t(`docx_to_epub.source_${row.source}`)"
              />
            </div>
            <UButton
              v-if="optionalRows.length"
              color="neutral"
              variant="ghost"
              size="sm"
              block
              :icon="isShowingOptional ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'"
              :label="$t(`docx_to_epub.optional_${isShowingOptional ? 'hide' : 'show'}`, { n: optionalRows.length })"
              :aria-expanded="isShowingOptional"
              @click="isShowingOptional = !isShowingOptional"
            />
          </div>
          <UAlert
            v-else
            color="neutral"
            variant="subtle"
            icon="i-heroicons-information-circle"
            :title="$t('docx_to_epub.no_headings')"
          />
        </template>

        <!-- ③ 預覽及報告 -->
        <template v-else-if="step === 3 && result">
          <DocxToEpubTables
            v-if="result.tables.length"
            :model-value="choices.tablesAsRows"
            :tables="result.tables"
            :capture="tableCapture"
            :files="tablePdfs"
            :error="tablePdfError"
            :is-multiple="docx.length > 1"
            :disabled="isBusy"
            @update:model-value="choices = { ...choices, tablesAsRows: $event }"
            @select="selectTablePdfs"
          />
          <DocxToEpubChoices
            v-model="choices"
            :blank-lines="result.blankLines"
            :marked-titles="result.markedTitles"
            :possible-captions="result.possibleCaptions"
            :contents-pages="result.contentsPages"
            :tab-name="result.tabName"
            :page-breaks="result.pageBreaks"
            :typed-notes="result.typedNotes"
            :paragraphs="analysis?.paragraphs"
            :is-changed="hasUnappliedChoices"
            :disabled="isBusy"
            @apply="applyChoices"
          />
          <div class="grid lg:grid-cols-2 gap-6">
            <DocxToEpubReport
              v-model:confirmed="confirmed"
              :report="result.report"
              :paragraphs="analysis?.paragraphs"
            />
            <DocxToEpubOutline :entries="result.outline" />
          </div>
        </template>

        <!-- ④ 下載 -->
        <template v-else-if="step === 4 && result">
          <div class="flex items-center gap-3 p-3 rounded-lg ring ring-default">
            <UIcon
              name="i-heroicons-document-text"
              class="size-6 text-primary shrink-0"
            />
            <div class="min-w-0">
              <p
                class="font-medium truncate"
                v-text="fileName"
              />
              <p
                class="text-xs text-muted"
                v-text="fileSummary"
              />
            </div>
          </div>

          <div class="flex flex-col gap-2 p-4 rounded-lg bg-elevated/50 ring ring-default">
            <div class="flex flex-wrap gap-2">
              <UButton
                :to="readerPreviewUrl"
                target="_blank"
                external
                icon="i-heroicons-book-open"
                trailing-icon="i-heroicons-arrow-top-right-on-square"
                :label="$t('docx_to_epub.preview_reader')"
              />
              <UButton
                color="neutral"
                variant="outline"
                icon="i-heroicons-arrow-down-tray"
                :label="$t('docx_to_epub.preview_download')"
                :disabled="!isPreviewDownloadable"
                @click="downloadPreview"
              />
            </div>
            <p
              v-if="!isPreviewDownloadable"
              class="text-xs text-error"
              v-text="$t('docx_to_epub.preview_blocked')"
            />
            <p
              class="text-xs text-muted"
              v-text="$t('docx_to_epub.preview_hint')"
            />
          </div>

          <UAlert
            v-if="!isDownloadable"
            color="error"
            variant="subtle"
            icon="i-heroicons-x-circle"
            :title="blockedTitle"
            :description="$t('docx_to_epub.blocked_description')"
            :actions="[{
              label: $t('docx_to_epub.back_to_report'),
              color: 'neutral',
              variant: 'outline',
              icon: 'i-heroicons-chevron-left',
              onClick: () => { step = 3 },
            }]"
          />

          <div class="flex flex-col items-start gap-1">
            <UButton
              size="lg"
              icon="i-heroicons-arrow-down-tray"
              :label="$t('docx_to_epub.download')"
              :disabled="!isDownloadable"
              @click="download"
            />
            <p
              v-if="!isDownloadable"
              class="text-xs text-muted"
              v-text="$t('docx_to_epub.download_blocked_hint')"
            />
          </div>
        </template>

        <DocxToEpubReview
          v-if="isReviewAvailable && (breakdown || (step > 2 && result))"
          :title="meta.title.trim() || breakdown?.files[0]?.name || fileName"
          :is-broken="!!breakdown"
          :author="meta.author.trim()"
          :collect="reviewFiles"
          :disabled="isBusy"
        />

        <template #footer>
          <div class="flex flex-wrap items-center justify-end gap-2">
            <p
              v-if="step === 4"
              class="text-sm text-muted text-right"
              v-text="$t('docx_to_epub.create_book_hint')"
            />
            <UButton
              v-if="step > 1"
              v-bind="backButton"
              class="sm:hidden"
            />
            <UButton
              v-if="step === 4"
              variant="outline"
              trailing-icon="i-heroicons-arrow-right"
              :to="localeRoute({ name: 'new-book' })"
              :label="$t('docx_to_epub.create_book')"
            />
            <UButton
              v-else
              v-bind="nextButton"
            />
          </div>
        </template>
      </UCard>
    </PageBody>
  </PageContainer>
</template>

<script setup lang="ts">
import type { RejectedFile } from '~/utils/docxToEpub'
import {
  COVER_ACCEPT,
  DOCX_ACCEPT,
  acceptedManuscripts,
  coverMediaType,
  blockingItems,
  groupReport,
  createGeneration,
  manuscriptKind,
  stillRejected,
} from '~/utils/docxToEpub'

type Step = 1 | 2 | 3 | 4

const { t: $t } = useI18n()
const localeRoute = useLocaleRoute()
const { BOOK3_URL } = useRuntimeConfig().public
const { isAvailable: isReviewAvailable, check: checkReview } = useDocxReviewAvailability()
onMounted(checkReview)
const { showErrorToast } = useToastComposable()
const { upgradeSessionPermissions, isAuthenticating } = useAuth()

const {
  step,
  files,
  setFiles,
  parts,
  mergeGaps,
  docx,
  cover,
  meta,
  analysis,
  splitLevel,
  altCaptions,
  choices,
  hasUnappliedChoices,
  suggestedSplitLevel,
  articleCount,
  rows,
  aiHeadings,
  gaps,
  isWordTrusted,
  setRole,
  setAll,
  result,
  confirmed,
  progress,
  aiFailure,
  aiResume,
  runAnalyze,
  runAi,
  resumeAiAfter,
  runBuild,
  tablePdfs,
  tableCapture,
  tablePdfError,
  setTablePdfs,
  fileName,
  isDownloadable,
  isPreviewDownloadable,
  download,
  downloadPreview,
  breakdown,
  reviewFiles,
} = useDocxToEpub()

useSeoMeta({
  title: () => $t('docx_to_epub.page_title'),
  ogTitle: () => $t('docx_to_epub.page_title'),
})

const REQUIREMENT_KEYS = [
  'requirement_format',
  'requirement_headings',
  'requirement_footnotes',
  'requirement_images',
  'requirement_unsupported',
  'requirement_cover',
] as const
const LANGUAGE_ITEMS = [
  { label: '繁體中文', value: 'zh-TW' },
  { label: '简体中文', value: 'zh-CN' },
  { label: 'English', value: 'en' },
]
const LEVEL_ITEMS = [
  { label: 'H1', value: 1 },
  { label: 'H2', value: 2 },
  { label: 'H3', value: 3 },
]
const INDENTS: Record<number, string> = { 1: '', 2: 'pl-4', 3: 'pl-8' }
const STEP_TITLE_KEYS: Record<Step, string> = {
  1: 'docx_to_epub.upload_title',
  2: 'docx_to_epub.step_headings',
  3: 'docx_to_epub.preview_title',
  4: 'docx_to_epub.download_title',
}

/** Whether the files just chosen are still being looked at, before which there is nothing to go on with. */
const isSorting = ref(false)
const isBusy = computed(() => !!progress.value || isSorting.value)
const cardTitle = computed(() => $t(STEP_TITLE_KEYS[step.value]))
// UStepper reads a numeric model value as a 0-based index, not as an item value.
const steps = computed(() => (['upload', 'headings', 'preview', 'download'] as const).map((key, index) => ({
  title: $t(`docx_to_epub.step_${key}`),
  disabled: index + 1 > step.value,
})))

// Takes UStepper's 0-based index. Only backwards: going forward runs the analysis or build that the next button owns.
function goToStep(index: string | number | undefined) {
  const target = (Number(index) + 1) as Step
  if (target < step.value) { step.value = target }
}

// Refused files, which hold the next step until replaced or left out.
const rejected = ref<RejectedFile[]>([])
const docxError = computed(() => (['doc', 'locked', 'damaged', 'other'] as const).flatMap((kind) => {
  const names = rejected.value.filter(file => file.kind === kind).map(({ name }) => name)
  return names.length
    ? [$t(`docx_to_epub.docx_rejected_${kind}`, { files: names.join($t('docx_to_epub.list_separator')) })]
    : []
}).join('\n'))
const coverError = ref('')
/** Which files took the place of others of the same name. */
const replacedNotice = ref('')

const docxGeneration = createGeneration()

// The dropzone ignores `accept`, so a dropped HEIC or .pages is refused here too.
const docxModel = computed({
  get: () => files.value,
  set: async (chosen: File[] | null | undefined) => {
    docxGeneration.bump()
    const isCurrent = docxGeneration.start()
    isSorting.value = true
    try {
      const sorted = await Promise.all((chosen ?? []).map(async file => ({ file, kind: await manuscriptKind(file) })))
      if (!isCurrent()) { return }
      // A manuscript chosen again takes the place of the one before.
      const { files: accepted, replaced } = acceptedManuscripts(sorted)
      replacedNotice.value = replaced.length ? $t('docx_to_epub.docx_replaced', { files: replaced.join($t('docx_to_epub.list_separator')) }) : ''
      // With nothing accepted yet, or all taken away, a new choice starts afresh.
      const earlier = files.value.length && sorted.length ? rejected.value : []
      rejected.value = stillRejected(earlier, sorted.map(({ file, kind }) => ({ name: file.name, kind })))
      await setFiles(accepted)
    }
    catch (error) {
      showErrorToast($t('docx_to_epub.analyze_failed'), { description: (error as Error)?.message })
    }
    finally { if (isCurrent()) { isSorting.value = false } }
  },
})
const coverModel = computed({
  get: () => cover.value,
  set: (file: File | null | undefined) => {
    coverError.value = file && !coverMediaType(file) ? $t('docx_to_epub.cover_rejected') : ''
    cover.value = file && !coverError.value ? file : null
  },
})

const canGoNext = computed(() => {
  switch (step.value) {
    case 1: return !!(docx.value.length && !rejected.value.length && cover.value && meta.value.title.trim() && meta.value.author.trim())
    case 2: return !!analysis.value
    default: return !!result.value && !hasUnappliedChoices.value
  }
})

async function goNext() {
  try {
    if (step.value === 1 && !analysis.value) { await runAnalyze() }
    if (step.value === 2 && !result.value) { await runBuild() }
  }
  catch (error) {
    const title = step.value === 1 ? 'docx_to_epub.analyze_failed' : 'docx_to_epub.build_failed'
    showErrorToast($t(title), { description: (error as Error)?.message })
    return
  }
  // Recheck after the await: a run whose inputs changed discards its result, and a required field may now be empty.
  const isStepDone = (
    canGoNext.value
    && (step.value !== 1 || !!analysis.value)
    && (step.value !== 2 || !!result.value)
  )
  if (!isStepDone) { return }
  if (step.value < 4) { step.value = (step.value + 1) as Step }
}

async function selectTablePdfs(files: File[]) {
  try { await setTablePdfs(files) }
  catch (error) {
    showErrorToast($t('docx_to_epub.tables_pdf_failed'), { description: (error as Error)?.message })
  }
}

async function applyChoices() {
  try { await runBuild() }
  catch (error) {
    showErrorToast($t('docx_to_epub.build_failed'), { description: (error as Error)?.message })
  }
}

const backButton = computed(() => ({
  variant: 'outline' as const,
  color: 'neutral' as const,
  disabled: isBusy.value,
  label: $t('publish_wizard.back'),
  onClick: () => goToStep(step.value - 2),
}))
const nextButton = computed(() => ({
  label: $t('publish_wizard.next'),
  loading: isBusy.value,
  disabled: isBusy.value || !canGoNext.value,
  onClick: goNext,
}))

const splitLevelItems = computed(() => [
  { label: $t('docx_to_epub.split_h1'), value: 1, disabled: isBusy.value },
  { label: $t('docx_to_epub.split_h2'), value: 2, disabled: isBusy.value },
])

const isShowingOptional = ref(false)
// Lines the build leaves as body text unless ticked, kept after the headings so they do not break up the outline.
const optionalRows = computed(() => rows.value.filter(row => !row.isHeading && !row.checked))
const listedRows = computed(() => [
  ...rows.value.filter(row => row.isHeading || row.checked),
  ...(isShowingOptional.value ? optionalRows.value : []),
])
const allChecked = computed(() => {
  const headings = rows.value.filter(row => row.isHeading || row.checked)
  if (headings.length && headings.every(row => row.checked)) { return true }
  return headings.some(row => row.checked) ? 'indeterminate' as const : false
})

const altExamples = computed(() => [...new Set(analysis.value?.captionAlts)].slice(0, 3)
  .map(text => `「${text}」`).join(''))
const altCaptionItems = computed(() => (['show', 'hide'] as const).map(value => ({
  value, label: $t(`docx_to_epub.alt_captions_${value}`),
})))
const gapsDescription = computed(() => gaps.value.map(gap => $t('docx_to_epub.gap', gap)).join('\n'))
// Counts what was ticked for the author, or where nothing was, what is left to them.
const aiNotice = computed(() => {
  const { ticked, all } = aiHeadings.value
  return all
    ? {
        title: ticked ? $t('docx_to_epub.ai_judged_title', { n: ticked }) : $t('docx_to_epub.ai_suggested_title', { n: all }),
        description: $t(`docx_to_epub.${isWordTrusted.value ? 'ai_suggested' : 'ai_judged'}_description`),
      }
    : null
})
// What the list below rests on while AI has not finished.
const aiFallback = computed(() => {
  const n = rows.value.filter(row => row.source === 'number' && row.isHeading).length
  return n ? $t('docx_to_epub.ai_fallback_number', { n }) : $t('docx_to_epub.ai_fallback_word')
})
const resumeActions = computed(() => (aiResume.value
  ? [{
      label: $t('docx_to_epub.ai_resume', aiResume.value),
      color: 'neutral' as const,
      variant: 'outline' as const,
      disabled: isBusy.value,
      onClick: () => { runAi({ isResuming: true }) },
    }]
  : []))

const readerPreviewUrl = `${BOOK3_URL}/reader/epub?standalone=1`

const fileSummary = computed(() => [
  meta.value.author.trim(),
  $t('docx_to_epub.chapter_count', { n: result.value?.outline.length ?? 0 }),
  formatBytes(result.value?.epub.byteLength ?? 0),
].join(' · '))

const blockedTitle = computed(() => {
  const { red, yellow } = groupReport(blockingItems(result.value?.report ?? [], confirmed.value))
  const parts = [
    red.length && $t('docx_to_epub.blocked_red', { n: red.length }),
    yellow.length && $t('docx_to_epub.blocked_yellow', { n: yellow.length }),
  ].filter(Boolean)
  return $t('docx_to_epub.blocked_title', { items: parts.join($t('docx_to_epub.list_separator')) })
})
</script>
