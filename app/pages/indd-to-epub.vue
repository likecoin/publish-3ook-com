<template>
  <PageContainer>
    <PageHeader :title="$t('indd_to_epub.page_title')">
      <!-- Desktop only: at 390px the title and two buttons crowd the bar,
         so phones get the same buttons in each card's footer. -->
      <template #right>
        <div class="hidden sm:flex items-center gap-2">
          <p
            v-if="nextHint"
            class="hidden lg:block text-sm text-muted text-right"
            v-text="nextHint"
          />
          <UButton
            v-if="step > 1"
            v-bind="backButton"
          />
          <UButton
            v-if="step < 5"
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

        <InddFailure
          v-if="failure"
          :failure="failure"
        />
        <p
          v-if="failedFile"
          class="text-sm font-medium text-error break-words"
          v-text="$t('indd_to_epub.files_failed', { name: failedFile })"
        />

        <!-- ① 上載 -->
        <template v-if="step === 1">
          <div class="grid sm:grid-cols-3 gap-4">
            <UFormField
              v-for="field in uploads"
              :key="field.key"
              :label="$t(field.label)"
              :error="errors[field.key] || undefined"
              :help="field.help"
              :ui="{ error: 'whitespace-pre-line break-words' }"
              required
            >
              <UFileUpload
                :model-value="field.file"
                :accept="field.accept"
                :multiple="field.key !== 'cover'"
                reset
                :disabled="isBusy"
                :icon="field.icon"
                :layout="field.key === 'cover' ? 'grid' : 'list'"
                :label="$t(field.drop)"
                :description="$t(field.hint)"
                :file-delete="REMOVE_BUTTON"
                class="w-full min-h-40"
                @update:model-value="selectFile(field.key, $event)"
              />
            </UFormField>
          </div>
          <UAlert
            v-if="sizeNotice"
            color="warning"
            variant="subtle"
            icon="i-heroicons-exclamation-triangle"
            :description="sizeNotice"
            :ui="{ title: 'text-highlighted', description: 'text-default' }"
          />
          <UAlert
            v-if="unsupportedNotice"
            color="warning"
            variant="subtle"
            icon="i-heroicons-exclamation-triangle"
            :title="$t('indd_to_epub.files_unsupported')"
            :description="unsupportedNotice"
            :ui="{ title: 'text-highlighted', description: 'text-default' }"
            role="status"
          />
          <InddFiles
            v-if="isInFiles && files.plan.value"
            :files="files"
            :pdfs="pdfs"
            :disabled="isBusy"
            @pair="pairFile"
            @range="giveRange"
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
            <UFormField
              :label="$t('indd_to_epub.isbn_label')"
              :help="$t('indd_to_epub.isbn_hint')"
            >
              <UInput
                v-model="meta.isbn"
                :disabled="isBusy"
                class="w-full"
              />
            </UFormField>
            <UFormField
              :label="$t('indd_to_epub.date_label')"
              :help="$t('indd_to_epub.date_hint')"
            >
              <UInput
                v-model="meta.date"
                type="date"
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
                v-text="$t('indd_to_epub.optional_meta_hint')"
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
            :description="$t('indd_to_epub.privacy_note')"
          />
          <UCheckbox
            v-model="hasConsent"
            :label="$t('indd_to_epub.consent_label')"
            :disabled="isBusy"
          />

          <div class="rounded-lg bg-elevated/50 ring ring-default p-4 text-sm">
            <p class="flex items-center gap-1.5 font-semibold">
              <UIcon
                name="i-heroicons-document-text"
                class="text-primary"
              />
              {{ $t('indd_to_epub.requirements_title') }}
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
                <span v-text="$t(`indd_to_epub.${key}`)" />
              </li>
            </ul>
          </div>
        </template>

        <!-- ② 核對資料 -->
        <template v-else-if="step === 2">
          <InddQuestions
            v-model:meta="meta"
            :questions="questions"
            :headings="headings"
            :wording="wording"
            :disabled="isBusy"
            @files="goToStep(0)"
          />
        </template>

        <!-- ③ 確認章名 -->
        <template v-else-if="step === 3">
          <PictureJudging
            :pictures="pictures"
            :places="places"
            :disabled="isBusy"
            @judge="pictures.runBehind"
          />
          <UAlert
            v-if="!book?.contents.size && headings.isAiDue.value"
            color="warning"
            variant="subtle"
            icon="i-heroicons-exclamation-triangle"
            :title="$t('indd_to_epub.titles_unasked')"
            :description="$t('indd_to_epub.titles_unasked_description')"
            :actions="[{ label: $t('indd_to_epub.titles_ask'), color: 'neutral', variant: 'solid', disabled: isBusy, onClick: () => askAi({}) }]"
          />
          <HeadingReview
            :headings="headings"
            :nav-level="questions.navLevel.value"
            :is-signed-in-nav="questions.isSignedInNav.value"
            :publisher="questions.publisherFilled.value"
            :page-name-of="questions.pageNameOf"
            :disabled="isBusy"
            @ai="askAi"
            @levels="goToStep(1)"
          />
        </template>

        <!-- ④ 預覽及報告 -->
        <template v-else-if="step === 4 && result">
          <p
            class="text-sm"
            v-text="$t(result.outline.length > 1 ? 'indd_to_epub.summary' : 'indd_to_epub.summary_undivided', { ...result.counts, contents: result.contents.length, chapters: result.outline.length })"
          />
          <UAlert
            v-if="warnings.length"
            color="warning"
            variant="subtle"
            icon="i-heroicons-exclamation-triangle"
            :title="$t('indd_to_epub.warnings_title')"
            :description="warnings.map(({ kind, count }) => $t(`indd_to_idml.warning_${kind}`, count)).join('\n')"
            :ui="{ description: 'whitespace-pre-line' }"
          />
          <DocxToEpubChoices
            v-model="choices"
            :blank-lines="result.blankLines"
            :paragraphs="book?.infos"
            keeps-blank-space
            :has-openers="hasOpeners"
            :is-changed="hasUnappliedChoices"
            :disabled="isBusy"
            @apply="applyChoices"
          />
          <div class="grid lg:grid-cols-2 gap-6">
            <DocxToEpubReport
              v-model:confirmed="confirmed"
              :report="result.report"
              :paragraphs="book?.infos"
              :wording="wording"
            />
            <DocxToEpubOutline :entries="result.contents" />
          </div>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-heroicons-arrow-down-tray"
            class="self-start"
            :label="$t('indd_to_epub.download_report')"
            @click="downloadReport"
          />
        </template>

        <!-- ⑤ 下載 -->
        <template v-else-if="step === 5 && result">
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
              onClick: () => { step = 4 },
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

        <template #footer>
          <div class="flex flex-wrap items-center justify-end gap-2">
            <p
              v-if="step === 5"
              class="text-sm text-muted text-right"
              v-text="$t('docx_to_epub.create_book_hint')"
            />
            <p
              v-else-if="nextHint"
              class="text-sm text-muted text-right"
              v-text="nextHint"
            />
            <UButton
              v-if="step > 1"
              v-bind="backButton"
              class="sm:hidden"
            />
            <UButton
              v-if="step === 5"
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
      <InddProgress
        :work="work"
        :pictures="pictures"
        :notice="notice"
        :is-cancellable="isCancellable"
        :is-cancelling="isCancelling"
        :is-authenticating="isAuthenticating"
        @cancel="cancel"
        @retry="retryPictures"
        @skip="skipPictures"
      />
    </PageBody>
  </PageContainer>
</template>

<script setup lang="ts">
import { useDocumentVisibility, useEventListener } from '@vueuse/core'
import type { ReportItem } from '@likecoin/docx-to-epub'
import { InddPdfError } from '~/composables/useInddToEpub'
import type { InddFailure as Failure } from '~/composables/useInddFailure'
import { COVER_ACCEPT, blockingItems, coverMediaType, groupReport } from '~/utils/docxToEpub'
import { PDF_FILE_MISSING } from '~/utils/indd-convert'
import { withoutDoubles } from '~/utils/idmlFile'
import { nameItemPages } from '~/utils/inddFiles'
import type { PageRange } from '~/utils/inddRanges'
import { inEnglish } from '~/utils/inddReportEnglish'
import { BOOK_ACCEPT, INDD_SIZE_ADVISED, PDF_ACCEPT, PDF_SIZE_ADVISED, isBookFileName, isPdfFileName } from '~/utils/inddToEpub'

type Step = 1 | 2 | 3 | 4 | 5
type UploadKey = 'indd' | 'pdf' | 'cover'

const { t: $t, locale } = useI18n()
const localeRoute = useLocaleRoute()
const { BOOK3_URL } = useRuntimeConfig().public
const { showErrorToast } = useToastComposable()
const { upgradeSessionPermissions, isAuthenticating } = useAuth()

const {
  step, indds, pdfs, files, isInFiles, fileInHand, places, cover, meta, book, warnings, choices, hasUnappliedChoices, hasOpeners, result, confirmed, progress, work, hasConsent, isCancellable, isCancelling, cancel, headings, pictures, questions,
  runCheck, runRange, runPair, runRead, runBuild, reportFailure, fileName, isDownloadable, isPreviewDownloadable, download, downloadPreview, downloadReport,
} = useInddToEpub()

/** How what was waited for in another tab ended, told by the name of this one until it is looked at. */
const ended = ref<'done' | 'failed' | null>(null)
useSeoMeta({
  title: () => (ended.value ? $t(`indd_to_epub.tab_${ended.value}`, { title: $t('indd_to_epub.page_title') }) : $t('indd_to_epub.page_title')),
  ogTitle: () => $t('indd_to_epub.page_title'),
})

const REQUIREMENT_KEYS = ['requirement_book', 'requirement_pdf', 'requirement_pictures', 'requirement_tables', 'requirement_direction', 'requirement_browser'] as const
// Sentry then notes a click by this name, and not by the label, which holds the file's name.
const REMOVE_BUTTON = { 'data-sentry-element': 'remove-file' } as object
const LANGUAGE_ITEMS = [
  { label: '繁體中文', value: 'zh-TW' },
  { label: '简体中文', value: 'zh-CN' },
  { label: 'English', value: 'en' },
]
const STEP_TITLE_KEYS: Record<Step, string> = {
  1: 'indd_to_epub.upload_title',
  2: 'indd_to_epub.step_questions',
  3: 'docx_to_epub.step_headings',
  4: 'docx_to_epub.preview_title',
  5: 'docx_to_epub.download_title',
}

const isBusy = computed(() => !!progress.value)
const cardTitle = computed(() => $t(STEP_TITLE_KEYS[step.value]))
// UStepper reads a numeric model value as a 0-based index, not as an item value.
const steps = computed(() => (['docx_to_epub.step_upload', 'indd_to_epub.step_questions', 'docx_to_epub.step_headings', 'docx_to_epub.step_preview', 'docx_to_epub.step_download'] as const).map((key, index) => ({
  title: $t(key),
  disabled: index + 1 > step.value,
})))

// Takes UStepper's 0-based index. Only backwards: going forward runs the analysis or build that the next button owns.
function goToStep(index: string | number | undefined) {
  const target = (Number(index) + 1) as Step
  if (target < step.value) { step.value = target }
}

const errors = reactive<Record<UploadKey, string>>({ indd: '', pdf: '', cover: '' })
/** Which of an INDD and an IDML of the same name is used. */
const insteadNotice = ref('')
const uploads = computed(() => [
  { key: 'indd' as const, file: indds.value, accept: BOOK_ACCEPT, icon: 'i-heroicons-document-arrow-up', label: 'indd_to_epub.indd_label', drop: 'indd_to_epub.indd_drop', hint: 'indd_to_epub.indd_hint', help: insteadNotice.value || $t('indd_to_epub.idml_hint') },
  { key: 'pdf' as const, file: pdfs.value, accept: PDF_ACCEPT, icon: 'i-heroicons-document-arrow-up', label: 'indd_to_epub.pdf_label', drop: 'indd_to_epub.pdf_drop', hint: 'indd_to_epub.pdf_hint' },
  { key: 'cover' as const, file: cover.value, accept: COVER_ACCEPT, icon: 'i-heroicons-photo', label: 'docx_to_epub.cover_label', drop: 'docx_to_epub.cover_drop', hint: 'docx_to_epub.cover_hint' },
])
const isAccepted = {
  indd: (file: File) => isBookFileName(file.name),
  pdf: (file: File) => isPdfFileName(file.name),
  cover: (file: File) => !!coverMediaType(file),
}
const REJECTED_KEYS = { indd: 'indd_to_epub.indd_rejected', pdf: 'indd_to_epub.pdf_rejected', cover: 'docx_to_epub.cover_rejected' } as const

// The dropzone ignores `accept`, so other files dropped on it are refused here.
function selectFile(key: UploadKey, value: File | File[] | null | undefined) {
  if (key === 'cover') {
    const file = value as File | null | undefined
    const isRefused = !!file && !isAccepted.cover(file)
    errors.cover = isRefused ? $t(REJECTED_KEYS.cover) : ''
    cover.value = file && !isRefused ? file : null
    return
  }
  const chosen = (value ?? []) as File[]
  const accepted = chosen.filter(isAccepted[key])
  // Files are told of by their names alone.
  const named = accepted.filter((file, i) => accepted.findIndex(({ name }) => name === file.name) === i)
  const twice = accepted.filter(file => !named.includes(file)).map(({ name }) => name)
  const model = key === 'indd' ? indds : pdfs
  const { files: kept, instead } = key === 'indd' ? withoutDoubles(named, indds.value) : { files: named, instead: [] }
  const separator = $t('docx_to_epub.list_separator')
  errors[key] = [
    accepted.length < chosen.length && $t(REJECTED_KEYS[key]),
    twice.length && $t('indd_to_epub.files_twice', { names: [...new Set(twice)].join(separator) }),
  ].filter(Boolean).join('\n')
  if (key === 'indd') { insteadNotice.value = instead.length ? $t('indd_to_epub.files_instead', { names: instead.join(separator) }) : '' }
  // A file refused changes nothing of those already there.
  if (kept.length !== model.value.length || kept.some((file, i) => file !== model.value[i])) { model.value = kept }
}

const sizeNotice = computed(() => {
  const isLarge = indds.value.some(({ size }) => size > INDD_SIZE_ADVISED) || pdfs.value.some(({ size }) => size > PDF_SIZE_ADVISED)
  return isLarge ? $t('indd_to_epub.size_notice') : ''
})

/** What to do about files that cannot be made into one book yet. */
const unsupportedNotice = computed(() => {
  const [n, m] = [indds.value.length, pdfs.value.length]
  if (n > 1 && m === 1 && files.whole.value?.refusal === 'spreads') { return $t('indd_to_epub.files_in_spreads') }
  if (n === 1 && m > 1) { return $t('indd_to_epub.files_one_indd', { n: m }) }
  return ''
})
/** Whether the next step is to look over the files, and not yet to read them. */
const isToCheck = computed(() => step.value === 1 && isInFiles.value && !files.plan.value)
const areFilesReady = computed(() => {
  if (!indds.value.length || !pdfs.value.length || unsupportedNotice.value) { return false }
  return !isInFiles.value || !files.plan.value || (files.isReady.value && !files.unusedOf(pdfs.value).length)
})

const isPictureChoiceDue = computed(() => step.value === 3 && pictures.isUndecided.value)
const canGoNext = computed(() => {
  switch (step.value) {
    case 1: return !!(areFilesReady.value && cover.value && meta.value.title.trim() && meta.value.author.trim())
    case 2: return !!(book.value && !questions.jacketUnsaid.value.length && meta.value.title.trim() && meta.value.author.trim())
    case 3: return !!book.value && !isPictureChoiceDue.value
    default: return !!result.value && !hasUnappliedChoices.value
  }
})

const wording = computed(() => {
  const isEnglish = locale.value === 'en'
  if (!isEnglish && !places.value.files.length && !places.value.whole) { return undefined }
  return (item: ReportItem) => nameItemPages(isEnglish ? inEnglish(item) : item, places.value)
})

const failure = shallowRef<Failure | null>(null)
/** The file that stopped a book in several. */
const failedFile = ref('')
function clearFailure() {
  failure.value = null
  failedFile.value = ''
}
watch([indds, pdfs], clearFailure)

function showFailure(error: unknown) {
  if (error instanceof InddPdfError) {
    const said = $t(`indd_to_epub.pdf_${error.reason}`)
    const told = isInFiles.value && fileInHand.value ? `${fileInHand.value.name}\n${said}` : said
    // The place beside the upload is only on the first step.
    if (step.value === 1) { errors.pdf = told }
    else { showErrorToast(told) }
    return
  }
  failedFile.value = isInFiles.value ? fileInHand.value?.name ?? '' : ''
  failure.value = reportFailure(error)
}

/** How many of the runs that a button began are not over, with what they failed with told of. */
const handling = ref(0)
async function during(task: () => Promise<void>) {
  handling.value += 1
  try { await task() }
  finally { handling.value -= 1 }
}
/** Does one thing, and tells of what it fails with. */
const attempt = (task: () => Promise<void>) => during(async () => {
  clearFailure()
  try { await task() }
  catch (error) { showFailure(error) }
})

async function pairFile(at: number, file: File) {
  if (!isBusy.value) { await attempt(() => runPair(at, file)) }
}

async function giveRange(at: number, range: PageRange) {
  if (!isBusy.value) { await attempt(() => runRange(at, range)) }
}

const goNext = () => during(async () => {
  clearFailure()
  isNoticeDue.value = false
  try {
    if (step.value === 1 && !book.value) {
      // What the last try said of the same files no longer holds.
      errors.pdf = ''
      if (isToCheck.value) {
        await runCheck()
        return
      }
      await runRead()
    }
    // An EPUB there is already would be out of date with the first answer.
    if (step.value === 3 && (!result.value || pictures.count.value || pictures.unsettled.value)) {
      await runBuild()
      // Whoever stopped waiting stays here, as AI goes on.
      if (pictures.count.value) { return }
      if (pictures.unsettled.value) {
        isNoticeDue.value = true
        const { error } = pictures.unsettled.value
        if (isPdfFailure(error)) { showFailure(error) }
        return
      }
    }
  }
  catch (error) {
    showFailure(error)
    return
  }
  // Recheck after the await: a run whose inputs changed discards its result, and a required field may now be empty.
  const isStepDone = canGoNext.value && (step.value !== 1 || !!book.value) && (step.value !== 3 || !!result.value)
  // With no answer in doubt the questions are passed over; the next step tells of the levels, with a way back.
  const next = step.value === 1 && !questions.isAnyUnsure.value ? 3 : step.value + 1
  if (isStepDone && next <= 5) { step.value = next as Step }
})

// Signing for permission can outlast the start of a build, which new titles would throw away.
async function askAi(options: Parameters<typeof headings.runAi>[0]) {
  if (!isBusy.value) { await during(() => headings.runAi(options)) }
}

const isPdfFailure = (error: unknown) => error instanceof InddPdfError || (error as Error)?.message === PDF_FILE_MISSING
/** Set once the pictures are needed that AI could not look at behind the page. */
const isNoticeDue = ref(false)
const notice = computed(() => {
  if (!isNoticeDue.value || step.value !== 3 || !pictures.unsettled.value) { return '' }
  const reason = {
    permission: 'docx_to_epub.ai_permission',
    wallet: 'docx_to_epub.review_failed_wallet',
    quota: 'docx_to_epub.ai_quota',
    unavailable: 'indd_to_epub.judge_unavailable',
    failed: 'indd_to_epub.judge_failed',
  }[pictures.failure.value ?? 'failed']
  return $t('indd_to_epub.judge_unsettled', { reason: $t(reason), n: pictures.pending.value.length })
})
async function retryPictures() {
  if (pictures.failure.value === 'permission' && !await upgradeSessionPermissions()) { return }
  // Asked for again by going on, which waits for it.
  void pictures.runBehind()
  await goNext()
}
async function skipPictures() {
  pictures.skip()
  await goNext()
}

const applyChoices = () => attempt(runBuild)

const backButton = computed(() => ({
  variant: 'outline' as const,
  color: 'neutral' as const,
  disabled: isBusy.value,
  label: $t('publish_wizard.back'),
  onClick: () => goToStep(step.value - 2),
}))
const nextHint = computed(() => (isPictureChoiceDue.value && !isBusy.value ? $t('indd_to_epub.judge_first') : ''))
const nextButton = computed(() => ({
  label: step.value !== 1 || !isInFiles.value ? $t('publish_wizard.next') : $t(isToCheck.value ? 'indd_to_epub.files_check' : 'indd_to_epub.files_confirm'),
  loading: isBusy.value,
  disabled: isBusy.value || !canGoNext.value,
  onClick: goNext,
}))

// In another tab, whoever makes the book sees no more than the name of this one.
const isAtWork = computed(() => !!handling.value || isBusy.value || !!pictures.count.value)
watch(isAtWork, (isBegun) => {
  ended.value = null
  if (isBegun || !document.hidden) { return }
  ended.value = failure.value || errors.pdf || pictures.unsettled.value ? 'failed' : 'done'
}, { flush: 'post' })
watch(useDocumentVisibility(), (now) => { if (now === 'visible') { ended.value = null } })
useEventListener('beforeunload', (event: BeforeUnloadEvent) => {
  if (isAtWork.value) { event.preventDefault() }
})
onBeforeRouteLeave(() => !isAtWork.value || window.confirm($t('indd_to_epub.leave_warning')))

const readerPreviewUrl = `${BOOK3_URL}/reader/epub?standalone=1`

const fileSummary = computed(() => [
  meta.value.author.trim(),
  $t('indd_to_epub.contents_count', { n: result.value?.contents.length ?? 0 }),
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
