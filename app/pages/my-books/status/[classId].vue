<template>
  <PageContainer>
    <PageHeader :title="nftClassName || classId" />
    <PageBody class="space-y-10 pb-10">
      <BookStatusPendingChangesBar
        v-if="bookstoreApiStore.isAuthenticated && userIsOwner"
        :changes="changes"
        :audience="changeAudience"
        :sold-count="soldCount"
        :needs-wallet-signature="needsWalletSignature"
        :is-saving="isSavingChanges"
        :last-saved-at="lastSavedAt"
        @save="saveAllChanges"
        @discard="discardAllChanges"
        @jump="(tab: BookStatusTab) => (selectedTabItemIndex = tab)"
      />

      <AppErrorAlert v-model="error" />

      <UAlert
        v-if="pendingSyncWallet"
        color="warning"
        variant="subtle"
        icon="i-heroicons-arrows-right-left"
        :title="$t('ownership_transfer.sync_title')"
        :description="$t('ownership_transfer.sync_description', { wallet: pendingSyncWallet })"
        :actions="[{
          label: $t('ownership_transfer.sync_action'),
          color: 'warning',
          loading: isSyncingOwnership,
          onClick: syncPendingOwnership,
        }]"
      />
      <UAlert
        v-else-if="pendingConfirmWallet"
        color="warning"
        variant="subtle"
        icon="i-heroicons-clock"
        :title="isPendingConfirmTimedOut
          ? $t('ownership_transfer.pending_timeout_title')
          : $t('ownership_transfer.pending_title')"
        :description="isPendingConfirmTimedOut
          ? $t('ownership_transfer.pending_timeout', { wallet: pendingConfirmWallet })
          : $t('ownership_transfer.pending_description', { wallet: pendingConfirmWallet })"
        :actions="isPendingConfirmTimedOut
          ? [{ label: $t('ownership_transfer.pending_reload'), color: 'warning', onClick: () => reloadNuxtApp() }]
          : undefined"
      />

      <UProgress
        v-if="isLoading"
        animation="carousel"
      >
        <template #indicator>
          {{ $t('loading.progress') }}
        </template>
      </UProgress>

      <!-- Nothing mounts before the listing answers: which panes a listing may
         even have is its own answer to give, and the book-shaped ones read the
         chain the moment they mount. -->
      <template v-if="bookstoreApiStore.isAuthenticated && hasLoadedListing">
        <!-- Labels only: each pane below mounts on its first visit and then stays
           mounted (v-show), so edits survive visiting another tab while they
           wait in the bar and an unopened tab fetches nothing. -->
        <UTabs
          v-model="selectedTabItemIndex"
          class="w-full"
          :items="tabItems"
          :content="false"
        />

        <!-- Held back for a merch item, not merely hidden: every card here reads the
           chain, and there is no contract at a merch item's id to read. -->
        <div
          v-if="visitedTabs.has('details') && !isMerch"
          v-show="selectedTabItemIndex === 'details'"
          class="space-y-10 mt-4"
        >
          <BookStatusBookFilesCard
            :key="filesRefreshCounter"
            :class-id="classId"
            :can-edit="userIsOwner"
            :cover-error="coverError"
            :file-links-error="fileLinksError"
            :sold-count="soldCount"
            :file-links="chainFileLinks"
            :saved-file-urls="chainSavedFileUrls"
            :cover-url="chainCoverUrl"
            :is-cover-pending="isCoverPending"
            @cover-replaced="handleCoverReplaced"
            @files-replaced="handleFilesReplaced"
          />
          <BookStatusBookDetailsSection
            ref="detailsSectionRef"
            :class-id="classId"
            :class-listing-info="classListingInfo"
            :settings="listingSettings"
          />
          <!-- Last on the tab: only our own team reads these identifiers, and
             only when support asks for them. -->
          <BookStatusBookTechnicalDetailsCard
            :class-id="classId"
            :can-edit="userIsOwner"
            :can-open-in-reader="userIsOwner && !pendingSyncWallet"
            :cover-url="chainCoverUrl"
            :file-links="chainFileLinks"
            :file-links-error="fileLinksError"
          />
        </div>

        <div
          v-if="visitedTabs.has('description') && isMerch"
          v-show="selectedTabItemIndex === 'description'"
          class="space-y-10 mt-4"
        >
          <BookStatusMerchDescriptionCard
            :settings="listingSettings"
            :can-edit="userIsOwner"
          />
        </div>

        <div
          v-if="visitedTabs.has('pricing')"
          v-show="selectedTabItemIndex === 'pricing'"
          class="space-y-10 mt-4"
        >
          <!-- Beside the price, as in the wizard: what a buyer may do with the
             file is a term of the sale. Locked here — the upload decided it.
             A good has no file to protect. -->
          <BookStatusFileProtectionCard
            v-if="!isMerch"
            :model-value="listingSettings.hideDownload.value"
          />

          <!-- No second edition on a merch item: each edition carries its own stock,
             and two of them over one shelf of hardware oversells it. The member
             price rides on the single edition instead. -->
          <BookStatusEditionsCard
            v-model:prices="prices"
            :class-id="classId"
            :stock-balance="stockBalance"
            :locked="changeCount > 0"
            :can-add-edition="userIsOwner && !isMerch"
            :has-existing-signature-image="hasExistingSignatureImage"
            :is-merch="isMerch"
            @restocked="calculateStock"
            @added="refreshListingInfo"
            @error="(message: string) => (error = message)"
          />
          <PublishPricingForm
            v-if="userIsOwner && editedPrices.length"
            ref="managePricingFormRef"
            v-model:prices="editedPrices"
            v-model:signature-image="signatureImage"
            :has-existing-signature-image="hasExistingSignatureImage"
            :is-merch="isMerch"
          />
          <!-- Adult-only, AI audio and the free preview are all terms of a
             book; none of them means anything on a shipped good. -->
          <BookStatusBookListingSettingsCard
            v-if="userIsOwner && !isMerch"
            :settings="listingSettings"
            :is-book-unlisted="isBookUnlisted"
          />
          <!-- Owner only: the contract takes the owner's signature, and a good has no contract. -->
          <BookStatusOwnershipTransferCard
            v-if="canTransferOwnership"
            :class-id="classId"
            :owner-wallet="sessionWallet!"
            :needs-stripe-connect="classListingInfo.connectedWallets?.[ownerWallet!] !== undefined"
            @transferred="handleOwnershipTransferred"
            @sync-needed="handleOwnershipSyncNeeded"
            @confirmation-pending="handleOwnershipConfirmationPending"
            @transferring="handleOwnershipTransferring"
          />
        </div>

        <div
          v-if="visitedTabs.has('summary')"
          v-show="selectedTabItemIndex === 'summary'"
          class="mt-4"
        >
          <BookStatusBookSummaryTab
            :key="summaryRefreshCounter"
            v-model:prices="editedPrices"
            :class-id="classId"
            :class-listing-info="classListingInfo"
            :store-url="affiliationLink"
            :settings="listingSettings"
            :is-free-book="isFreeBook"
            :can-edit="userIsOwner"
            :pending-changes="changes"
            :has-store-metadata-mismatch="hasStoreMetadataMismatch"
            :is-merch="isMerch"
            :pending-shipment-count="pendingShipmentCount"
            @go-to-tab="(tab: BookStatusTab) => (selectedTabItemIndex = tab)"
          />
        </div>

        <div
          v-if="visitedTabs.has('sales')"
          v-show="selectedTabItemIndex === 'sales'"
          class="space-y-10 mt-4"
        >
          <UAlert
            v-if="isMerch ? pendingShipmentCount > 0 : pendingNFTCount > 0"
            color="warning"
            variant="subtle"
            icon="i-heroicons-exclamation-circle"
            :title="isMerch
              ? $t('status_page.pending_ship_banner_title', { count: pendingShipmentCount })
              : $t('status_page.pending_send_banner_title', { count: pendingNFTCount })"
            :description="isMerch
              ? $t('status_page.pending_ship_banner_description')
              : $t('status_page.pending_send_banner_description')"
          />
          <BookStatusSalesOrdersTab
            :class-id="classId"
            :owner-wallet="ownerWallet"
            :is-merch="isMerch"
            :book-name="nftClassName"
            @reduce-pending-nft="handleReducePendingNft"
            @shipped="handleShipped"
          />
          <BookStatusPurchaseLinksCard
            :class-id="classId"
            :prices="prices"
            :book-name="nftClassName"
          />
          <BookStatusModeratorWalletsCard
            ref="moderatorWalletsCardRef"
            v-model="listingSettings.moderatorWallets.value"
            :can-edit="userIsOwner"
          />
        </div>
      </template>
    </PageBody>
  </PageContainer>
</template>

<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import type { ClassListingData, ClassListingPrice } from '~/types'
import { BOOK_STATUS_TABS, RETIRED_BOOK_STATUS_TABS, type BookStatusTab } from '~/types/book'
import type { PriceFormItem } from '~/types/publish'
import type { BookEditEditionChange } from '~/composables/useBookEditChanges'
import { mapListingPriceToFormItem, mapPriceFormItemsToPayload, hasFreeEditionDraft, getSoldCount } from '~/utils/listing'
import { isBookUnlistedDraft } from '~/utils/listing-status'
import { getCoverUrlErrorKey, hasContentFingerprint } from '~/utils/iscn'
import { getReservedNftCount, isSameWallet, pollUntilConfirmed } from '~/utils/ownership-transfer'
import type { IscnFileLinks, IscnFileLinksContext } from '~/utils/iscnFileLinks'
import type { StoreMetadataConflict, StoreMetadataDriftField } from '~/utils/store-metadata-drift'
import { STOCK_BALANCE_UNKNOWN } from '~/constant'

const { t: $t } = useI18n()

const { BOOK3_URL } = useRuntimeConfig().public
const apiFetch = useLikeCoApiFetch()
const bookstoreApiStore = useBookstoreApiStore()
const { updateBookListingSetting, updateEditionPrice, uploadSignImages } = bookstoreApiStore
const nftStore = useNftStore()
const { wallet: sessionWallet } = storeToRefs(bookstoreApiStore)
const { lazyFetchClassMetadataById } = nftStore
const { getBalanceOf, getClassOwner } = useNFTContractReader()
const { showSuccessToast, showErrorToast } = useToastComposable()
const {
  syncOwnership,
  fetchPendingSyncWallet,
  fetchReservedNftHolder,
  transferReservedNftOrWarn,
} = useBookOwnershipTransfer()

const route = useRoute()
const localeRoute = useLocaleRoute()
const { publicLikerId } = usePublicLikerId()

const error = ref('')
const isLoading = ref(false)
const classId = ref<string>(route.params.classId as string)
const classListingInfo = ref<ClassListingData>({} as ClassListingData)
const prices = ref<ClassListingPrice[]>([])
const stockBalance = ref(STOCK_BALANCE_UNKNOWN)

// A good has no ISCN metadata, no file, no lending state and mints nothing, so
// most of this page is book-shaped and has to be gated. Absent means book, so
// this stays false until the listing says otherwise.
const isMerch = computed(() => classListingInfo.value.productType === 'merch')

// Panes wait for the listing: until it answers `isMerch` reads false for a merch item,
// and 書籍資料 fires its chain reads from an immediate watch during setup, so a
// guard evaluated in that window would still see the default.
const hasLoadedListing = ref(false)
// The session the listing was fetched for: a signed-out fetch omits owner-only fields,
// `connectedWallets` among them, which the transfer's Stripe check reads.
const listingWallet = ref<string>()

// What BookDetailsSection exposes to the save orchestration.
interface BookDetailsSectionApi {
  isChainDirty: boolean
  changedFields: string[]
  storeSourcedFields: StoreMetadataDriftField[]
  storeConflicts: StoreMetadataConflict[]
  coverUrl: string
  setCoverUrl: (coverUrl: string) => void
  fileLinks: IscnFileLinksContext
  savedFileUrls: string[]
  setFiles: (links: IscnFileLinks) => void
  saveChain: () => Promise<boolean>
  discardChain: () => Promise<void>
}
// shallowRef, not ref: ref() deep-unwraps, which would turn the refs inside
// fileLinks into the plain arrays they are not — and then FileLinksFields'
// contentFingerprints.value.push() has no .value to push through.
const detailsSectionRef = shallowRef<BookDetailsSectionApi | null>(null)

// The bookstore holds metadata that disagrees with the chain rather than merely
// filling a gap; only the author can pick a side, so 狀態與摘要 lists it as a todo.
const hasStoreMetadataMismatch = computed(() => !!detailsSectionRef.value?.storeConflicts.length)

// 書檔 lists the chain form's file rows and 技術資料 hand-edits them; 書籍資料
// owns them, so both read its form rather than fetching their own copy.
const chainFileLinks = computed(() => detailsSectionRef.value?.fileLinks ?? null)
const chainCoverUrl = computed(() => detailsSectionRef.value?.coverUrl ?? '')
const chainSavedFileUrls = computed<string[]>(() => detailsSectionRef.value?.savedFileUrls ?? [])
// The cover is one key in the chain form's own diff, so 書檔's badge and the save
// bar's 封面圖片 entry are the same fact rather than two comparisons to keep aligned.
const isCoverPending = computed(() => !!detailsSectionRef.value?.changedFields.includes('coverUrl'))

// Editable copy of the editions, diffed per edition against a baseline taken
// at load; the manage-mode pricing form writes into it and the bar saves the
// dirty ones through the per-edition PUT.
const editedPrices = ref<PriceFormItem[]>([])
const editionBaselines = ref<string[]>([])
const signatureImage = ref<File | null>(null)
const managePricingFormRef = ref<{ validate: () => Promise<boolean> } | null>(null)
const hasExistingSignatureImage = computed(() => !!classListingInfo.value.enableSignatureImage)

// Read from the draft so pricing an edition down to free forces Plus reading
// on in the same save, rather than only after the post-save refetch. The draft
// is empty until the listing loads, so the persisted prices seed it.
const isFreeBook = computed(() => (editedPrices.value.length
  ? hasFreeEditionDraft(editedPrices.value)
  : (classListingInfo.value.prices || []).some(p => Number(p.price) === 0)))

// Read from the draft, so the notice follows the sale-state radio rather than
// waiting for the save.
const isBookUnlisted = computed(() => isBookUnlistedDraft(editedPrices.value))

// One settings instance for the whole page: the /settings POST echoes every
// field back, so the tabs that edit different fields must share state.
const listingSettings = useBookListingSettings({
  classListingInfo: () => classListingInfo.value,
  isFreeBook,
})

const moderatorWalletsCardRef = ref<{ pendingInput: boolean, reset: () => void } | null>(null)

function rebuildEditionDraft() {
  editedPrices.value = prices.value.map(mapListingPriceToFormItem)
  editionBaselines.value = editedPrices.value.map(item => JSON.stringify(item))
}

function getEditionChanges(): BookEditEditionChange[] {
  return editedPrices.value
    .map((item, index) => ({
      index,
      name: item.name,
      changedFields: getChangedKeysFromSnapshot(
        editionBaselines.value[index] ?? '',
        item as unknown as Record<string, unknown>,
      ),
    }))
    .filter(change => change.changedFields.length > 0)
}

// The pending-changes ledger the bar, the tab badge and the summary tab share.
const { changes, changeCount, authorChangeCount, changeAudience, needsWalletSignature } = useBookEditChanges({
  chainChangedFields: () => detailsSectionRef.value?.changedFields ?? [],
  chainStoreSourcedFields: () => detailsSectionRef.value?.storeSourcedFields ?? [],
  settingsChangedKeys: () => listingSettings.changedSettingKeys(),
  editionChanges: getEditionChanges,
  signatureChanged: () => !!signatureImage.value,
  descriptionTab: () => (isMerch.value ? 'description' : 'details'),
})

const isSavingChanges = ref(false)
const lastSavedAt = ref<number | null>(null)
// Remounts the summary tab after a save so its chain-metadata copy refetches.
const summaryRefreshCounter = ref(0)
// Same for the files tab, on discard as well as save: it holds the picked
// cover's preview and its 待儲存 badge, neither of which survives either.
const filesRefreshCounter = ref(0)
// Set by a save the cover would fail, and shown on the dropzone that fixes it.
const coverError = ref('')
// Same, for a book left with no content URL at all — shown by the file list.
const fileLinksError = ref('')

// Reverting the offending edit by hand also takes the save bar away, so without
// this the complaint would outlive the save it belongs to.
watch(changeCount, (count) => {
  if (!count) {
    coverError.value = ''
    fileLinksError.value = ''
  }
})

const tabItems = computed(() => [
  {
    label: $t('status_page.tab_summary'),
    value: 'summary',
    // The unsaved-changes count, as the mock shows it: on the status tab.
    badge: changeCount.value || undefined,
  },
  isMerch.value
    ? { label: $t('status_page.tab_description'), value: 'description' }
    : { label: $t('status_page.tab_book_details'), value: 'details' },
  { label: $t('status_page.tab_pricing'), value: 'pricing' },
  { label: $t('status_page.tab_sales_orders'), value: 'sales' },
])

// An unrecognised ?tab= would leave every pane unmounted, so fall back. A
// retired one (書檔, now part of 書籍資料) resolves rather than falling back, so
// existing links land where their content went.
const queryTab = route.query.tab as string
const initialTab: BookStatusTab = BOOK_STATUS_TABS.includes(queryTab as BookStatusTab)
  ? (queryTab as BookStatusTab)
  : (RETIRED_BOOK_STATUS_TABS.get(queryTab) ?? 'summary')
const selectedTabItemIndex = ref<BookStatusTab>(initialTab)

// A pane mounts on its first visit and stays mounted from then on, so an
// unopened tab costs no fetches while edits still survive tab switches.
// 'details' is seeded regardless: it owns the chain form whose changed fields,
// store-metadata conflicts and file links 書籍狀態 renders. A good has no chain
// form, so its pane is held back by `isMerch` in the template — the listing
// arrives after this runs, which is too late to seed differently.
const visitedTabs = reactive(new Set<BookStatusTab>([selectedTabItemIndex.value, 'details']))

watch(selectedTabItemIndex, (value) => {
  if (value) {
    visitedTabs.add(value)
    navigateTo(localeRoute({ query: { ...route.query, tab: value } }), { replace: true })
  }
})

// Same ordering problem from the other side: `?tab=` resolves before the
// listing says what it sells, and a book and a merch item each lack one of the tabs.
watch(hasLoadedListing, (loaded) => {
  if (loaded && !tabItems.value.some(item => item.value === selectedTabItemIndex.value)) {
    selectedTabItemIndex.value = 'summary'
  }
})

// A good has no contract to read a name off, so its title comes from the
// listing doc, which is the only place it is ever written.
const nftClassName = computed(() => (isMerch.value
  ? classListingInfo.value.name
  : nftStore.getClassMetadataById(classId.value as string)?.name))
const affiliationLink = computed(() => {
  const baseUrl = `${BOOK3_URL}/store/${classId.value}`
  if (publicLikerId.value) {
    return `${baseUrl}?from=@${publicLikerId.value}`
  }
  return baseUrl
})
const ownerWallet = computed(() => classListingInfo?.value?.ownerWallet)
const userIsOwner = computed(() => !!sessionWallet.value && ownerWallet.value === sessionWallet.value)
const pendingNFTCount = computed(() => classListingInfo.value.pendingNFTCount || 0)
// The merch counterpart: orders paid for but not yet shipped.
const pendingShipmentCount = computed(() => classListingInfo.value.pendingShipmentCount || 0)
const soldCount = computed(() => getSoldCount(classListingInfo.value.prices))

watch(sessionWallet, async (newWallet) => {
  // Recovery state belongs to the session that read it; signing in on this page skips onMounted.
  setPendingOwnershipSync(null)
  isTransferringOwnership.value = false
  if (newWallet) {
    if (hasLoadedListing.value) {
      // eslint-disable-next-line no-console
      await refreshListingInfo().catch(err => console.error(err))
    }
    await calculateStock()
    if (hasLoadedListing.value && userIsOwner.value && !isMerch.value) {
      checkPendingOwnershipSync()
    }
  }
  else {
    stockBalance.value = STOCK_BALANCE_UNKNOWN
  }
})

// Keep the cached listing copy of prices in sync after reorders, and rebuild
// the edit draft from the fresh order. Reorders are locked while edits pend,
// so this never wipes anything the bar is still counting.
watch(prices, (value) => {
  classListingInfo.value.prices = value
  rebuildEditionDraft()
})

onMounted(async () => {
  isLoading.value = true
  try {
    await refreshListingInfo()

    // Reads `contractURI` on chain, and a merch item has no contract deployed at its
    // id — the call fails rather than coming back empty.
    if (!isMerch.value) {
      lazyFetchClassMetadataById(classId.value as string)
    }
    if (sessionWallet.value) {
      await calculateStock()
    }
    if (userIsOwner.value && !isMerch.value) {
      checkPendingOwnershipSync()
    }
  }
  catch (err) {
    error.value = (err as Error).toString()
  }
  finally {
    isLoading.value = false
  }
})

async function refreshListingInfo() {
  let wallet: string | undefined
  let classData: ClassListingData
  // A sign-in during the request makes its answer the signed-out one, so ask again.
  do {
    wallet = sessionWallet.value
    classData = await apiFetch<ClassListingData>(`/likernft/book/store/${classId.value}`)
  } while (wallet !== sessionWallet.value)
  classListingInfo.value = classData
  prices.value = classListingInfo.value.prices
  hasLoadedListing.value = true
  listingWallet.value = wallet
}

async function calculateStock() {
  // Guarded here rather than at each caller: `balanceOf` is an on-chain read,
  // and a merch item has no contract at its id, so the call fails outright. Its stock
  // is the edition's own number, with no minted supply to reconcile against.
  // Until the listing answers, `isMerch` reads false; onMounted recalculates after.
  if (!hasLoadedListing.value || isMerch.value) {
    stockBalance.value = STOCK_BALANCE_UNKNOWN
    return
  }
  const pendingNFTCount = classListingInfo.value.pendingNFTCount || 0
  const wallet = sessionWallet.value
  const [count, reservedNftHolder] = await Promise.all([
    getBalanceOf(classId.value, wallet as string),
    fetchReservedNftHolder(classId.value).catch(() => undefined),
  ])
  // A switch of account mid-read leaves the newer calculation to answer.
  if (wallet !== sessionWallet.value) { return }
  // Unknown rather than off by one: a failed read cannot say whether #0 is still here.
  if (reservedNftHolder === undefined) {
    stockBalance.value = STOCK_BALANCE_UNKNOWN
    return
  }
  const reservedNftCount = getReservedNftCount(reservedNftHolder, wallet)
  const manuallyAssignedNFTCount = prices.value
    .filter(price => !price.isAutoDeliver)
    .reduce((total, price) => total + (price.stock || 0), 0)
  stockBalance.value = (Number(count) - manuallyAssignedNFTCount - reservedNftCount - pendingNFTCount) || 0
}

function handleCoverReplaced(coverUrl: string) {
  detailsSectionRef.value?.setCoverUrl(coverUrl)
  coverError.value = ''
}

function handleFilesReplaced(links: IscnFileLinks) {
  detailsSectionRef.value?.setFiles(links)
}

// Set when the contract already names another owner but the listing still names us.
const pendingSyncWallet = ref<string | null>(null)
const pendingSyncTxHash = ref<`0x${string}`>()
// Set while a broadcast transfer has no outcome yet, so a second one cannot start.
const pendingConfirmWallet = ref<string | null>(null)
// A timeout proves nothing about the outcome, so the transfer stays held until a reload reads the chain.
const isPendingConfirmTimedOut = ref(false)

const canTransferOwnership = computed(() => {
  return (
    userIsOwner.value
    && !isMerch.value
    && !pendingSyncWallet.value
    && !pendingConfirmWallet.value
    && listingWallet.value === sessionWallet.value
  )
})
const isSyncingOwnership = ref(false)

// Bumped whenever newer state supersedes a chain read still in flight.
let ownershipCheckId = 0

async function checkPendingOwnershipSync() {
  // A late background check must not cancel the poll or sync that already owns the recovery state.
  if (isTransferringOwnership.value || pendingConfirmWallet.value || pendingSyncWallet.value) { return }
  const checkId = ++ownershipCheckId
  try {
    const wallet = await fetchPendingSyncWallet({
      classId: classId.value,
      listingOwner: ownerWallet.value,
      sessionWallet: sessionWallet.value,
    })
    if (checkId === ownershipCheckId) {
      pendingSyncWallet.value = wallet
    }
  }
  catch (err) {
    // eslint-disable-next-line no-console
    console.error(err)
  }
}

function setPendingOwnershipSync(newOwnerWallet: string | null, txHash?: `0x${string}`) {
  ownershipCheckId += 1
  pendingConfirmWallet.value = null
  isPendingConfirmTimedOut.value = false
  pendingSyncWallet.value = newOwnerWallet
  pendingSyncTxHash.value = txHash
}

// A background check landing mid-transfer would set the sync banner and unmount the card running it.
const isTransferringOwnership = ref(false)

function handleOwnershipTransferring(isTransferring: boolean) {
  isTransferringOwnership.value = isTransferring
  if (isTransferring) {
    ownershipCheckId += 1
  }
}

function handleOwnershipSyncNeeded(newOwnerWallet: string, txHash?: `0x${string}`) {
  setPendingOwnershipSync(newOwnerWallet, txHash)
}

async function handleOwnershipConfirmationPending(newOwnerWallet: string) {
  setPendingOwnershipSync(null)
  pendingConfirmWallet.value = newOwnerWallet
  const checkId = ownershipCheckId
  const result = await pollUntilConfirmed(
    async () => isSameWallet(await getClassOwner(classId.value), newOwnerWallet),
    { isCancelled: () => checkId !== ownershipCheckId },
  )
  if (result === 'cancelled') { return }
  if (result === 'timeout') {
    isPendingConfirmTimedOut.value = true
    return
  }
  setPendingOwnershipSync(newOwnerWallet)
  await syncPendingOwnership()
}

onBeforeUnmount(() => {
  ownershipCheckId += 1
})

async function syncPendingOwnership() {
  if (!pendingSyncWallet.value || isSyncingOwnership.value) { return }
  isSyncingOwnership.value = true
  // Snapshotted: a sign-out or account switch mid-sync resets the recovery state these come from.
  const checkId = ownershipCheckId
  const newOwnerWallet = pendingSyncWallet.value
  const fromWallet = sessionWallet.value
  try {
    await syncOwnership(classId.value, { newOwnerWallet, txHash: pendingSyncTxHash.value })
    if (checkId !== ownershipCheckId) { return }
    await transferReservedNftOrWarn({
      classId: classId.value,
      fromWallet: fromWallet as `0x${string}`,
      toWallet: newOwnerWallet as `0x${string}`,
    })
    if (checkId !== ownershipCheckId) { return }
    await handleOwnershipTransferred(newOwnerWallet)
  }
  catch (err) {
    showErrorToast(err)
  }
  finally {
    isSyncingOwnership.value = false
  }
}

// Refreshed before leaving: the unsaved-changes guard can cancel the navigation,
// and the page must not keep offering owner controls to the former owner.
async function handleOwnershipTransferred(recipient: string) {
  showSuccessToast($t('ownership_transfer.success', { recipient }), { duration: 5000 })
  setPendingOwnershipSync(null)
  await refreshListingInfo().catch(() => {})
  await navigateTo(localeRoute({ name: 'my-books' }))
}

function handleReducePendingNft() {
  classListingInfo.value.pendingNFTCount = (classListingInfo.value.pendingNFTCount || 0) - 1
}

function handleShipped() {
  classListingInfo.value.pendingShipmentCount = (classListingInfo.value.pendingShipmentCount || 0) - 1
}

// Two-phase save: REST first, the wallet-signed chain tx last, per-group
// failure handling. A failed group keeps its changes counted in the bar; a
// wallet reject therefore never rolls back the settings that already saved.
// The complaint is already rendered beside the control that fixes it; this is
// the part the author would otherwise miss while looking at another tab.
function failOnDetailsTab(message: string) {
  showErrorToast(message)
  selectedTabItemIndex.value = 'details'
}

// 訂價 mounts on its first visit, so an edition unlisted from 狀態與摘要 has no
// form to ask yet. Mounting the pane hidden keeps one validation path, and puts
// the errors on the fields that hold them rather than in a toast alone.
async function validateEditionDraft(): Promise<boolean> {
  visitedTabs.add('pricing')
  await nextTick()
  const form = managePricingFormRef.value
  return form ? form.validate() : true
}

async function saveAllChanges() {
  if (isSavingChanges.value) { return }
  const details = detailsSectionRef.value
  // A wallet typed but never added would be silently dropped by the save.
  if (moderatorWalletsCardRef.value?.pendingInput) {
    showErrorToast($t('errors.add_moderator_wallet'))
    selectedTabItemIndex.value = 'sales'
    return
  }
  // Ahead of every group, not inside the chain one: a cover the tx would reject
  // is knowable now, and bailing later would leave the settings saved and the
  // chain half not. Older books can hold a URL the current rules reject.
  // Both rules belong to the file card: their fields moved there, so ISCNForm
  // can no longer address either error to a field of its own, and a save that
  // refuses has to say where the fix is.
  if (details?.isChainDirty) {
    const coverErrorKey = getCoverUrlErrorKey(details.coverUrl)
    coverError.value = coverErrorKey ? $t(coverErrorKey) : ''
    if (coverError.value) { return failOnDetailsTab(coverError.value) }

    const fingerprints = details.fileLinks.contentFingerprints.value
    fileLinksError.value = hasContentFingerprint(fingerprints)
      ? ''
      : $t('iscn_form.content_fingerprint_required')
    if (fileLinksError.value) { return failOnDetailsTab(fileLinksError.value) }
  }
  // Pre-flight like the two above, and for the same reason: bailing once the
  // settings POST has gone through would save half of what the bar was counting.
  if ((getEditionChanges().length || signatureImage.value)
    && !(await validateEditionDraft())) {
    selectedTabItemIndex.value = 'pricing'
    return
  }
  isSavingChanges.value = true
  try {
    let savedSomething = false

    if (listingSettings.isListingSettingsDirty()) {
      try {
        await updateBookListingSetting(classId.value, listingSettings.buildSettingsPayload())
        listingSettings.commitListingSnapshot()
        savedSomething = true
      }
      catch (err) {
        handleGroupSaveError($t('nft_book_form.sale_settings'), err)
        return
      }
    }

    const editionChanges = getEditionChanges()
    if (editionChanges.length || signatureImage.value) {
      try {
        const mapped = mapPriceFormItemsToPayload(editedPrices.value)
        for (const change of editionChanges) {
          const listingIndex = prices.value[change.index]?.index
          const payload = mapped[change.index]
          if (listingIndex === undefined || !payload) { continue }
          await updateEditionPrice(classId.value, listingIndex, { price: payload })
          // Committed one by one so a mid-loop failure keeps only the
          // unsaved editions counted.
          const item = editedPrices.value[change.index]
          if (item) { editionBaselines.value[change.index] = JSON.stringify(item) }
        }
        if (signatureImage.value) {
          const form = new FormData()
          form.append('signImage', signatureImage.value)
          await uploadSignImages(form, classId.value)
          signatureImage.value = null
        }
        savedSomething = true
      }
      catch (err) {
        handleGroupSaveError($t('pages.editions'), err)
        return
      }
    }

    if (details?.isChainDirty) {
      try {
        if (!(await details.saveChain())) {
          // Validation failed; the form already shows the field errors.
          selectedTabItemIndex.value = 'details'
          return
        }
        savedSomething = true
        // The saved fingerprints can flip hideDownload, re-dirtying the
        // settings; sync that within the same save.
        if (listingSettings.isListingSettingsDirty()) {
          await updateBookListingSetting(classId.value, listingSettings.buildSettingsPayload())
          listingSettings.commitListingSnapshot()
        }
      }
      catch (err) {
        handleGroupSaveError($t('status_page.tab_book_details'), err)
        return
      }
    }

    if (savedSomething) {
      lastSavedAt.value = Date.now()
      showSuccessToast($t('status_page.settings_saved'))
      await refreshListingInfo()
      summaryRefreshCounter.value += 1
      filesRefreshCounter.value += 1
    }
  }
  finally {
    isSavingChanges.value = false
  }
}

function handleGroupSaveError(group: string, err: unknown) {
  // eslint-disable-next-line no-console
  console.error(err)
  const error = getApiErrorMessage(err, $t)
  showErrorToast($t('status_page.save_group_failed', { group, error }), { duration: 5000 })
}

async function discardAllChanges() {
  if (!window.confirm($t('status_page.discard_confirm'))) { return }
  listingSettings.restoreListingFromSnapshot()
  rebuildEditionDraft()
  moderatorWalletsCardRef.value?.reset()
  signatureImage.value = null
  await detailsSectionRef.value?.discardChain()
  filesRefreshCounter.value += 1
}

// Unsaved edits guard the page as a whole; the forms' own guards are off.
// Counted without the store-sourced ones: nagging about values the author never
// entered would train them to click through the dialog.
useEventListener('beforeunload', (event: BeforeUnloadEvent) => {
  if (authorChangeCount.value > 0) {
    event.preventDefault()
    event.returnValue = ''
  }
})

onBeforeRouteLeave(() => {
  if (authorChangeCount.value > 0) {
    return window.confirm($t('unsaved_changes_warning'))
  }
  return true
})
</script>
