<template>
  <!-- Category and keywords describe the book, so they belong with the title
  and description rather than with the identifiers below. -->
  <div class="flex flex-col gap-4">
    <div class="flex flex-col items-start gap-2">
      <UFormField
        name="genre"
        :label="$t('form.genre')"
        class="w-full"
        :hint="genreHint"
        :help="storeHint('genre') || $t('iscn_form.genre_help', { max: MAX_BOOK_GENRES })"
        required
      >
        <!-- Filtering is over the translated label, which is what the author
             reads: 「文學」, not the stored Literary Collections. -->
        <UInputMenu
          v-model="genresModel"
          multiple
          value-key="value"
          class="w-full"
          :items="genreItems"
          :placeholder="genrePlaceholder"
          :loading="isSuggesting"
          open-on-click
        />
      </UFormField>
      <div
        v-if="suggestedGenreOptions.length"
        class="flex flex-wrap items-center gap-1"
      >
        <span
          class="text-xs text-muted"
          v-text="$t('iscn_form.genre_ai_suggested')"
        />
        <UButton
          v-for="option of suggestedGenreOptions"
          :key="option.value"
          size="xs"
          variant="soft"
          icon="i-heroicons-plus"
          :label="option.label"
          :disabled="isGenreFull"
          @click="applySuggestedGenre(option.value)"
        />
      </div>
      <!-- A store genre filled in over the chain's is still the author's call,
           so each side offers a way to the other. -->
      <UButton
        v-if="storeReplacedGenre"
        size="xs"
        variant="soft"
        icon="i-heroicons-arrow-uturn-left"
        :label="$t('iscn_form.use_chain_genre', { genre: getGenreLabel(storeReplacedGenre) })"
        @click="emit('revertStoreValue', 'genre')"
      />
      <UButton
        v-else-if="storeGenreConflictLabel"
        size="xs"
        variant="soft"
        icon="i-heroicons-building-storefront"
        :label="$t('iscn_form.use_store_genre', { genre: storeGenreConflictLabel })"
        @click="emit('applyStoreValue', 'genre')"
      />
      <UButton
        icon="i-heroicons-sparkles"
        variant="soft"
        :label="$t('iscn_form.ai_suggest')"
        :loading="isSuggesting"
        :disabled="!canSuggestMetadata"
        @click="handleSuggestMetadata"
      />
      <p
        v-if="!canSuggestMetadata"
        class="text-xs text-muted"
        v-text="$t('iscn_form.ai_suggest_requires')"
      />
    </div>

    <!-- The list merges author-entered and AI keywords, so flag the provenance
    once a suggestion has run. The counter is the only cue at the cap: reka-ui
    rejects the add silently, without even its duplicate-tag invalid styling. -->
    <UFormField
      :label="$t('form.keywords')"
      class="text-left"
      :hint="`${formData.tags.length}/${MAX_BOOK_KEYWORDS}`"
      :help="storeHint('tags') || (hasSuggested ? $t('iscn_form.ai_keywords_hint') : prefilledHint('tags'))"
    >
      <UInputTags
        v-model="formData.tags"
        :max="MAX_BOOK_KEYWORDS"
        :placeholder="$t('iscn_form.enter_keywords')"
      />
    </UFormField>
  </div>
</template>

<script setup lang="ts">
import { watchDebounced } from '@vueuse/core'
import type { InputMenuItem } from '@nuxt/ui'
import type { ISCNFormData } from '~/types'
import type { ISCNPrefillableField } from '~/types/iscn'
import { buildGenreSuggestPayload } from '~/utils/genreSuggestPayload'
import { mergeBookKeywords, type StoreMetadataConflict, type StoreMetadataDriftField } from '~/utils/store-metadata-drift'

import { MAX_BOOK_KEYWORDS, BOOK_CATEGORIES, BOOK_CATEGORY_VALUES } from '~/constant/index'
import { MAX_BOOK_GENRES } from '~/utils/bookCategory'

const { t: $t, locale } = useI18n()

// contentExcerpt/tableOfContents enrich the AI suggestion where the host has
// them (the wizard); the edit flow suggests from title and description alone.
const {
  prefilledFields = [],
  contentExcerpt = '',
  tableOfContents = '',
  descriptionFull = '',
  storeSourcedFields = [],
  storeConflicts = [],
  storeReplacedGenre = '',
} = defineProps<{
  prefilledFields?: ISCNPrefillableField[]
  contentExcerpt?: string
  tableOfContents?: string
  // The author writes the full description first and may leave the short one
  // empty, so the suggestion reads whichever they actually filled in.
  descriptionFull?: string
  // Genre and keywords only; the identity and identifier groups take the other drift fields.
  storeSourcedFields?: StoreMetadataDriftField[]
  storeConflicts?: StoreMetadataConflict[]
  // The chain genre a staged store genre replaced, while the form still holds the store's.
  storeReplacedGenre?: string
}>()

const emit = defineEmits<{
  applyStoreValue: [field: StoreMetadataDriftField]
  revertStoreValue: [field: StoreMetadataDriftField]
}>()

const formData = defineModel<ISCNFormData>({ required: true })

const hasSuggested = defineModel<boolean>('hasSuggested', { default: false })

const prefilledHint = useIscnPrefilledHint(() => prefilledFields)

const storeHint = useIscnStoreHint(() => storeSourcedFields)

const bookCategoryOptions = BOOK_CATEGORIES.map(cat => ({
  label: getBookCategoryName(cat, locale.value),
  value: cat.value as string,
}))

function getGenreLabel(genre: string) {
  return getBookCategoryLabel(genre, BOOK_CATEGORIES, locale.value)
}

// Only set while the form holds a genre other than the store's.
const storeGenreConflictLabel = computed(() => {
  const conflict = storeConflicts.find(entry => entry.field === 'genre')
  return conflict ? getGenreLabel(conflict.storeValue) : ''
})

// Read through the resolver: an older draft has no list, and a staged store
// genre moves the primary without touching it.
const selectedGenres = computed(() => resolveBookGenres(formData.value))
const isGenreFull = computed(() => selectedGenres.value.length >= MAX_BOOK_GENRES)

function setGenres(genres: string[]) {
  const next = genres.slice(0)
  formData.value.genres = next
  formData.value.genre = next[0] || ''
}

const genresModel = computed({
  get: () => selectedGenres.value,
  set: (genres: string[]) => {
    const added = genres.find(genre => !selectedGenres.value.includes(genre))
    if (added && recentGenres.value.includes(added)) {
      useLogEvent('book_genre_recent_applied', { genre: added })
    }
    setGenres(genres)
    // An emptied list is the author's doing too, so it must not be refilled.
    shouldAutoSuggest.value = false
  },
})

const genrePlaceholder = computed(() => {
  if (!selectedGenres.value.length) { return $t('iscn_form.select_genre') }
  if (isGenreFull.value) { return '' }
  return $t('iscn_form.genre_add_more', { count: MAX_BOOK_GENRES - selectedGenres.value.length })
})

const { wallet } = storeToRefs(useWalletStore())
// Keyed off the wallet rather than read once on mount: wagmi restores the
// connection asynchronously, so a form mounted at page load would read an
// empty address and show no recent categories for the rest of the session.
const recentGenres = ref<string[]>([])
watch(wallet, (address) => {
  recentGenres.value = loadRecentGenres(address || '')
}, { immediate: true })

// Recently used first, each value listed once: reka-ui keys items by value.
// At the cap everything unpicked is disabled, which says why nothing more adds.
const genreItems = computed<InputMenuItem[][]>(() => {
  const toItem = (option: { label: string, value: string }) => ({
    ...option,
    disabled: isGenreFull.value && !selectedGenres.value.includes(option.value),
  })
  const recent = recentGenres.value
    .map(genre => bookCategoryOptions.find(option => option.value === genre))
    .filter(option => !!option)
  if (!recent.length) { return [bookCategoryOptions.map(toItem)] }
  const rest = bookCategoryOptions.filter(option => !recent.includes(option))
  return [
    [{ type: 'label', label: $t('iscn_form.recent_genres') }, ...recent.map(toItem)],
    [{ type: 'label', label: $t('iscn_form.other_genres') }, ...rest.map(toItem)],
  ]
})

const { showErrorToast } = useToastComposable()
const { isSuggesting, suggestBookMetadata } = useBookMetadataSuggest()
// What the AI last suggested. Only the first is ever applied on its own, and
// only to an empty field; the rest wait as chips for an explicit click.
const suggestedGenres = ref<string[]>([])
const suggestedGenreOptions = computed(() =>
  suggestedGenres.value
    .filter(genre => !selectedGenres.value.includes(genre))
    .map(genre => ({ value: genre, label: getGenreLabel(genre) })))
// Marks the primary as the AI's, as the bulk upload table does, until the author picks another.
const aiAppliedGenre = ref('')
const genreHint = computed(() => {
  const count = `${selectedGenres.value.length}/${MAX_BOOK_GENRES}`
  const isAiApplied = !!aiAppliedGenre.value && aiAppliedGenre.value === selectedGenres.value[0]
  return isAiApplied ? `${$t('iscn_form.genre_ai_suggested')} · ${count}` : count
})

const effectiveDescription = computed(() =>
  descriptionFull || formData.value.description)

const canSuggestMetadata = computed(() => {
  return !!formData.value.title && !!effectiveDescription.value
})

// Set by the wizard for a book being published, and cleared once the author picks
// a category or a request settles, so a remount never asks again.
const shouldAutoSuggest = defineModel<boolean>('autoSuggest', { default: false })

// A result arriving after the author left the step must not change a form
// they have reviewed, or one a publish is already reading.
let isDisposed = false
onScopeDispose(() => { isDisposed = true })

function tryAutoSuggest() {
  if (isDisposed || !shouldAutoSuggest.value || isSuggesting.value) { return }
  if (selectedGenres.value.length) {
    shouldAutoSuggest.value = false
    return
  }
  if (!canSuggestMetadata.value) { return }
  suggestMetadata('auto')
}

tryAutoSuggest()
// A file without a title or description waits for the author to stop typing them,
// so the suggestion is not made from a half-written description.
watchDebounced(
  [() => formData.value.title, effectiveDescription],
  tryAutoSuggest,
  { debounce: 2000 },
)

function handleSuggestMetadata() {
  if (isSuggesting.value) { return }
  useLogEvent('book_metadata_suggest_click')
  shouldAutoSuggest.value = false
  suggestMetadata('manual')
}

async function suggestMetadata(trigger: 'auto' | 'manual') {
  try {
    const result = await suggestBookMetadata({
      ...buildGenreSuggestPayload(
        {
          title: formData.value.title,
          description: effectiveDescription.value,
          language: formData.value.language,
        },
        { tableOfContents, contentExcerpt },
      ),
      existingKeywords: formData.value.tags,
    })
    if (isDisposed) { return }

    // The same merge the bookstore-drift staging runs: keywords the author did
    // not type are appended, deduped and capped, never replacing theirs.
    const existingTags = formData.value.tags
    const mergedTags = mergeBookKeywords(existingTags, result.keywords, MAX_BOOK_KEYWORDS)
    formData.value.tags = mergedTags
    // A full list adds nothing, so the provenance hint would be a lie.
    if (mergedTags.length > existingTags.length) { hasSuggested.value = true }

    // Guards against cross-repo drift of the duplicated category list.
    // `genres` is absent from an API that predates multiple categories.
    const suggested = resolveBookGenres(result)
      .filter(genre => BOOK_CATEGORY_VALUES.includes(genre))
    const isGenreValid = suggested.length > 0
    // An automatic request whose flag was cleared mid-flight met the author's own pick.
    const hasAuthorPickedGenre = (
      selectedGenres.value.length > 0
      || (trigger === 'auto' && !shouldAutoSuggest.value)
    )
    // Logged before the early return below so a rejected genre still counts as
    // a suggestion; an empty genre with keywords is a partial success, not none.
    const isGenreAutoApplied = isGenreValid && !hasAuthorPickedGenre
    useLogEvent('book_metadata_suggest_success', {
      keywords_added: mergedTags.length - existingTags.length,
      suggested_genre: suggested[0] || '',
      is_genre_auto_applied: isGenreAutoApplied,
      trigger,
    })
    if (!isGenreValid) { return }
    suggestedGenres.value = suggested
    if (isGenreAutoApplied) {
      setGenres(suggested.slice(0, 1))
      aiAppliedGenre.value = suggested[0] || ''
    }
  }
  catch (error) {
    if (isDisposed) { return }
    useLogEvent('book_metadata_suggest_failed', { error: (error as Error)?.message, trigger })
    // The author did not ask for this one; the button is still there to retry.
    if (trigger === 'manual') { showErrorToast($t('iscn_form.ai_suggest_failed')) }
  }
  finally {
    // Still set when the author left mid-request, so the next visit asks again.
    if (trigger === 'auto' && !isDisposed) { shouldAutoSuggest.value = false }
  }
}

function applySuggestedGenre(genre: string) {
  useLogEvent('book_metadata_suggest_genre_applied', { genre })
  if (!selectedGenres.value.length) { aiAppliedGenre.value = genre }
  setGenres([...selectedGenres.value, genre])
}
</script>
