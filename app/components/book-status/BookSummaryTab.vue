<template>
  <div class="flex flex-col gap-[16px] text-left">
    <!-- Unsaved changes: the same ledger the bar counts, spelled out with
         jump links, since this tab's badge is what carries the number. -->
    <UCard v-if="pendingChanges.length">
      <template #header>
        <h3
          class="font-bold font-mono"
          v-text="$t('status_page.pending_changes_title')"
        />
      </template>
      <ul class="space-y-1">
        <li
          v-for="entry in pendingChanges"
          :key="entry.key"
        >
          <UButton
            variant="link"
            color="neutral"
            :icon="getBookEditChangeIcon(entry) || 'i-heroicons-pencil-square'"
            :label="entry.label"
            @click="emit('goToTab', entry.tab)"
          />
        </li>
      </ul>
    </UCard>

    <BookStatusBookTodoCard
      :class-id="classId"
      :genre="iscnFormData.genre || storeStaged.genre"
      :isbn="iscnFormData.isbn || storeStaged.isbn"
      :pending-nft-count="classListingInfo.pendingNFTCount"
      :has-store-metadata-mismatch="hasStoreMetadataMismatch"
      :is-merch="isMerch"
      :pending-shipment-count="pendingShipmentCount"
      @go-to-tab="(tab: BookStatusTab) => emit('goToTab', tab)"
    />

    <!-- The draft is empty until the listing loads, and an editionless book has
         no sale state to show. -->
    <BookStatusBookSaleStateCard
      v-if="editedPrices.length"
      v-model:prices="editedPrices"
      :store-url="storeUrl"
      :can-edit="canEdit"
      :sold-count="soldCount"
      :is-pending-review="classListingInfo.isPendingReview ?? false"
      :is-hidden-by-platform="classListingInfo.isHidden ?? false"
    />

    <!-- Lending is the Plus library, which only ever holds books. -->
    <BookStatusBookLendingStateCard
      v-if="!isMerch"
      v-model="isPlusReadingEnabled"
      :can-edit="canEdit"
      :is-free-book="isFreeBook"
      :is-book-unlisted="isBookUnlisted"
    />

    <!-- Fed the edit draft, not the saved listing, so the two radios above show
         their effect before the save that applies it. Every line of it — cover,
         author, preview, audio, lending — is a book's. -->
    <PublishReviewReaderPreviewCard
      v-if="!isMerch"
      :prices="editedPrices"
      :title="iscnFormData.title"
      :subtitle="iscnFormData.alternativeHeadline"
      :author-name="resolveBookAuthorSummary(iscnFormData).name"
      :cover-image-src="coverImageSrc"
      :is-preview-enabled="isPreviewEnabled"
      :preview-percentage="previewPercentage"
      :is-downloadable="!hideDownload"
      :is-audio-allowed="!hideAudio"
      :is-plus-reading-enabled="isPlusReadingEnabled"
    />
  </div>
</template>

<script setup lang="ts">
import type { ClassListingData } from '~/types'
import type { BookStatusTab } from '~/types/book'
import type { BookListingSettingsContext } from '~/composables/useBookListingSettings'
import type { ISCNFormData } from '~/types/iscn'
import { getBookEditChangeIcon, type BookEditChangeEntry } from '~/composables/useBookEditChanges'
import type { PriceFormItem } from '~/types/publish'
import { getSoldCount } from '~/utils/listing'
import { isBookUnlistedDraft } from '~/utils/listing-status'
import { getCoverThumbnailURL } from '~/utils'
import { createEmptyISCNFormData } from '~/utils/iscn'
import { getStoreMetadataDrift } from '~/utils/store-metadata-drift'
import { BOOK_CATEGORY_VALUES, MAX_BOOK_KEYWORDS } from '~/constant'

const { t: $t } = useI18n()
const { loadClassMetadataIntoForm } = useNFTClassUpdater()

const { classId, classListingInfo, storeUrl, settings, isFreeBook = false, canEdit = false, pendingChanges = [], hasStoreMetadataMismatch = false, isMerch = false, pendingShipmentCount = 0 } = defineProps<{
  classId: string
  classListingInfo: ClassListingData
  storeUrl: string
  settings: BookListingSettingsContext
  isFreeBook?: boolean
  canEdit?: boolean
  pendingChanges?: BookEditChangeEntry[]
  // Passed down rather than recomputed here: the details tab owns the drift, so
  // a conflict the author resolves there stops being a todo immediately.
  hasStoreMetadataMismatch?: boolean
  // A good has no contract at its id, so nothing here may read the chain.
  isMerch?: boolean
  pendingShipmentCount?: number
}>()

const soldCount = computed(() => getSoldCount(classListingInfo.prices))

// Asked of the drift rules rather than re-derived:
// only a category or ISBN they would actually fill in counts as having one,
// or 尚未設定分類 and the details form would disagree about the same book.
const storeStaged = computed(() => getStoreMetadataDrift({
  listing: classListingInfo,
  formData: iscnFormData.value,
  genreVocabulary: BOOK_CATEGORY_VALUES,
  maxKeywords: MAX_BOOK_KEYWORDS,
}).staged)

const emit = defineEmits<{ goToTab: [tab: BookStatusTab] }>()

// The page's edition draft, so the sale-state control writes into the same
// state the pricing tab and the pending-changes bar work on.
const editedPrices = defineModel<PriceFormItem[]>('prices', { required: true })

const isBookUnlisted = computed(() => isBookUnlistedDraft(editedPrices.value))

const iscnFormData = ref<ISCNFormData>(createEmptyISCNFormData())

const {
  isPlusReadingEnabled,
  isPreviewEnabled,
  previewPercentage,
  hideDownload,
  hideAudio,
} = settings

// The chain metadata stores the cover as `ar://` / `ipfs://`, which no browser
// can fetch, so it has to be rewritten before it reaches an <img>.
const coverImageSrc = computed(() =>
  getCoverThumbnailURL(iscnFormData.value.coverUrl, { width: 240 }))

// Cached after any other tab loaded it; the summary reads, never writes. Never
// for a merch item: this reads `contractURI` on chain and nothing is deployed at a
// good's id, so the call fails rather than returning nothing.
watch([() => classId, () => isMerch], async () => {
  if (!classId || isMerch) { return }
  try {
    const loaded = await loadClassMetadataIntoForm(classId)
    if (loaded) {
      iscnFormData.value = loaded.formData
    }
  }
  catch (error) {
    // eslint-disable-next-line no-console
    console.error('Failed to load class metadata for the summary tab:', error)
  }
}, { immediate: true })
</script>
