import type { BulkUploadBook } from '~/types/bulk-upload'
import { BookUploadStatus } from '~/types/bulk-upload'
import type { BookPriceInDecimalByCurrency } from '~/types'
import type { PublishFileRecordWithBlob } from '~/types/publish'
import { createBookTokenMetadataBuilder, shouldHideDownload } from '~/utils/iscn'
import { shouldEnableCustomMessagePage } from '~/utils/listing'
import { detectEbookType } from '~/utils/ebookType'
import { buildIscnLinksFromFileRecords } from '~/utils/iscnLinks'
import { getRecordContentUri, isBulkCoverUploaded } from '~/utils/contentUri'
import { isBulkEbookUploadedInApp } from '~/utils/arweave'
import { getApiErrorMessage, isBatchFatalApiError } from '~/utils/apiError'
import { resolveShortDescription } from '~/utils/description'
import { MAX_DESCRIPTION_LENGTH } from '~/constant'

// isBatchFatal marks a failure whose cause dooms every remaining book, not just
// this one. See isBatchFatalApiError.
interface ProcessBookResult {
  success: boolean
  isBatchFatal?: boolean
}

interface ProcessingCallbacks {
  onStatusChange?: (bookId: string, status: BookUploadStatus, message?: string) => void
  onProgress?: (bookId: string, updates: Partial<BulkUploadBook>) => void
  onError?: (bookId: string, error: string) => void
}

export function useBulkUpload() {
  const { t: $t } = useI18n()
  const walletStore = useWalletStore()
  const bookstoreApiStore = useBookstoreApiStore()
  const { wallet } = storeToRefs(walletStore)
  const { validateWalletConsistency } = walletStore
  const { newBookListing } = bookstoreApiStore
  const { createNFTClass } = useNFTClassCreator()
  const {
    uploadFileRecordsToArweave,
    mintWithResume,
    isMintTransactionConfirmed,
  } = usePublishBook()
  const { BOOK3_URL } = useRuntimeConfig().public

  const isProcessing = ref(false)
  const currentBook = ref<BulkUploadBook | null>(null)
  const currentStep = ref('')

  async function processBook(
    book: BulkUploadBook,
    callbacks: ProcessingCallbacks = {},
  ): Promise<ProcessBookResult> {
    const { onStatusChange, onError } = callbacks

    try {
      isProcessing.value = true
      currentBook.value = book

      // Ensure wallet is connected
      await validateWalletConsistency()
      if (!wallet.value) {
        throw new Error('Wallet not connected')
      }

      // Step 1: Upload files to Arweave
      if (!isBulkCoverUploaded(book) || !isBulkEbookUploadedInApp(book)) {
        onStatusChange?.(book.id, BookUploadStatus.UPLOADING_FILES)
        await uploadFilesToArweave(book, callbacks)
      }

      // Step 2: Create NFT class (ISCN registration)
      if (!book.classId) {
        onStatusChange?.(book.id, BookUploadStatus.CREATING_NFT)
        await createNFTClassForBook(book, callbacks)
      }

      // Step 3: Mint NFT (mintNFTForBook is idempotent — see its receipt check)
      onStatusChange?.(book.id, BookUploadStatus.MINTING)
      await mintNFTForBook(book, callbacks)

      // Step 4: Create book listing
      onStatusChange?.(book.id, BookUploadStatus.LISTING)
      await createBookListing(book, callbacks)

      onStatusChange?.(book.id, BookUploadStatus.COMPLETED)
      useLogEvent('bulk_upload_book_completed', { book_id: book.id, class_id: book.classId })
      return { success: true }
    }
    catch (error: unknown) {
      const errorMessage = getApiErrorMessage(error, $t)
      useLogEvent('bulk_upload_book_failed', { book_id: book.id, error: errorMessage })
      onError?.(book.id, errorMessage)
      onStatusChange?.(book.id, BookUploadStatus.FAILED, errorMessage)
      return { success: false, isBatchFatal: isBatchFatalApiError(error) }
    }
    finally {
      isProcessing.value = false
      currentBook.value = null
      currentStep.value = ''
    }
  }

  // Adapter: maps the CSV-row book fields to shared upload records and back,
  // preserving the per-field resume model of the result CSV.
  async function uploadFilesToArweave(
    book: BulkUploadBook,
    callbacks: ProcessingCallbacks,
  ): Promise<void> {
    const { onProgress } = callbacks
    const records: PublishFileRecordWithBlob[] = []

    if (!isBulkCoverUploaded(book)) {
      if (!book.coverFile) {
        throw new Error('No cover image file found')
      }
      records.push({
        fileName: book.coverFile.name,
        fileType: book.coverFile.type,
        fileBlob: book.coverFile,
      })
    }

    if (!isBulkEbookUploadedInApp(book)) {
      // A mismatched result is stale; drop it so a failed upload cannot leave
      // it in the result CSV for the next resume to trust.
      book.bookArweaveId = undefined
      book.bookArweaveKey = undefined
      book.bookArweaveLink = undefined
      const ebookFile = book.epubFile || book.pdfFile
      if (!ebookFile) {
        throw new Error('No ebook file found')
      }
      // Header bytes only: detectEbookType reads the PDF magic or the EPUB's
      // first ZIP entry, never more. Reading the whole file here would cost a
      // second full read of a 200MB ebook and pin it for the whole upload —
      // the uploader hashes from its own single read.
      const detectedType = detectEbookType(await ebookFile.slice(0, 512).arrayBuffer())
      if (!detectedType) {
        throw new Error(`File ${ebookFile.name} is not a valid PDF or EPUB`)
      }
      book.detectedFileType = detectedType
      onProgress?.(book.id, { detectedFileType: detectedType })
      records.push({
        fileName: ebookFile.name,
        fileType: detectedType === 'epub' ? 'application/epub+zip' : 'application/pdf',
        fileBlob: ebookFile,
      })
    }

    await uploadFileRecordsToArweave(records, {
      encryptEbook: book.enableDRM,
      onRecordPrepare: (record) => {
        currentStep.value = record.fileType.startsWith('image/')
          ? 'uploading_cover'
          : 'uploading_ebook'
      },
      onRecordUploaded: (record) => {
        if (record.fileType.startsWith('image/')) {
          book.coverArweaveId = record.arweaveId
          book.coverFileLink = record.arweaveLink
          book.coverIpfsHash = record.ipfsHash
          onProgress?.(book.id, {
            coverArweaveId: record.arweaveId,
            coverFileLink: record.arweaveLink,
            coverIpfsHash: record.ipfsHash,
          })
        }
        else {
          book.bookArweaveId = record.arweaveId
          book.bookArweaveKey = record.arweaveKey
          book.bookArweaveLink = record.arweaveLink
          book.bookIpfsHash = record.ipfsHash
          book.bookFileSHA256 = record.fileSHA256
          onProgress?.(book.id, {
            bookArweaveId: record.arweaveId,
            bookArweaveKey: record.arweaveKey,
            bookArweaveLink: record.arweaveLink,
            bookIpfsHash: record.ipfsHash,
            bookFileSHA256: record.fileSHA256,
          })
        }
      },
    })
  }

  async function createNFTClassForBook(
    book: BulkUploadBook,
    callbacks: ProcessingCallbacks,
  ): Promise<void> {
    const { onProgress } = callbacks
    currentStep.value = 'creating_nft_class'

    const ebookFile = book.epubFile || book.pdfFile
    const fileType = book.detectedFileType ?? (book.epubFilename ? 'epub' : 'pdf')

    const { downloadableUrls, contentFingerprints, coverUrl } = buildIscnLinksFromFileRecords([
      {
        fileName: book.coverImageFilename,
        fileType: 'image/jpeg',
        arweaveId: book.coverArweaveId,
        arweaveLink: book.coverFileLink,
      },
      {
        fileName: ebookFile?.name || book.epubFilename || book.pdfFilename || `${book.title}.${fileType}`,
        fileType: fileType === 'epub' ? 'application/epub+zip' : 'application/pdf',
        arweaveId: book.bookArweaveId,
        arweaveLink: book.bookArweaveLink,
        arweaveKey: book.bookArweaveKey,
        fileSHA256: book.bookFileSHA256,
      },
    ])

    const iscnFormData = ref({
      type: 'Book',
      title: book.title,
      // The catalog line is never optional on chain, only optional in the CSV.
      description: resolveShortDescription(
        book.description,
        book.descriptionFull,
        MAX_DESCRIPTION_LENGTH,
      ),
      alternativeHeadline: '',
      isbn: book.isbn || '',
      publisher: {
        name: book.publisher,
        description: book.publisherDescription || '',
      },
      publicationDate: book.publishDate || '',
      author: {
        name: book.authorName,
        description: book.authorDescription || '',
      },
      contributors: [],
      license: 'All Rights Reserved',
      customLicense: '',
      contentFingerprints,
      downloadableUrls,
      language: book.language,
      bookInfoUrl: '',
      tags: book.tags,
      coverUrl,
      genre: book.genre || '',
      genres: resolveBookGenres(book),
    })

    const { classId } = await createNFTClass({ iscnFormData })
    book.classId = classId
    onProgress?.(book.id, { classId })
  }

  async function mintNFTForBook(
    book: BulkUploadBook,
    callbacks: ProcessingCallbacks,
  ): Promise<void> {
    const { onProgress } = callbacks
    currentStep.value = 'minting_nft'

    if (!book.classId) {
      throw new Error('Class ID not found')
    }

    const buildTokenMetadata = createBookTokenMetadataBuilder({
      image: getRecordContentUri({ arweaveId: book.coverArweaveId, arweaveLink: book.coverFileLink }),
      title: book.title,
      authorName: book.authorName,
      publisherName: book.publisher,
      classId: book.classId,
      book3Url: BOOK3_URL as string,
    })

    await mintWithResume({
      classId: book.classId,
      mintTxHash: book.mintTxHash,
      buildTokenMetadata,
      onMintTxHashChange: (hash) => {
        book.mintTxHash = hash
        onProgress?.(book.id, { mintTxHash: hash })
      },
    })
  }

  async function createBookListing(
    book: BulkUploadBook,
    _callbacks: ProcessingCallbacks,
  ): Promise<void> {
    currentStep.value = 'creating_listing'

    if (!book.classId) {
      throw new Error('Class ID not found')
    }

    const priceInDecimalByCurrency: BookPriceInDecimalByCurrency = {}
    if (typeof book.listPriceHKD === 'number') {
      priceInDecimalByCurrency.hkd = Math.round(book.listPriceHKD * 100)
    }
    if (typeof book.listPriceTWD === 'number') {
      priceInDecimalByCurrency.twd = Math.round(book.listPriceTWD * 100)
    }
    const price = {
      name: {
        en: book.editionName,
        zh: book.editionName,
      },
      description: {
        en: book.editionDescription,
        zh: book.editionDescription,
      },
      priceInDecimal: Math.round(book.listPrice * 100),
      price: book.listPrice,
      stock: 0,
      isAutoDeliver: book.isAutoDeliver,
      isAllowCustomPrice: true,
      isUnlisted: false,
      autoMemo: book.autoMemo,
      ...(Object.keys(priceInDecimalByCurrency).length > 0 ? { priceInDecimalByCurrency } : {}),
    }

    await newBookListing(book.classId, {
      defaultPaymentCurrency: 'USD',
      connectedWallets: null,
      prices: [price],
      mustClaimToView: true,
      enableCustomMessagePage: shouldEnableCustomMessagePage([price]),
      // Only the CSV flag exists here — it is also the flag the upload ran under.
      hideDownload: shouldHideDownload({ encryptEbook: book.enableDRM }),
      hideAudio: !book.enableTTS,
      isAudioPlusReadingOnly: book.enableTTS && book.isPlusReadingEnabled && book.ttsLibraryOnly,
      isPlusReadingEnabled: book.isPlusReadingEnabled,
      isPreviewEnabled: book.isPreviewEnabled,
      previewPercentage: book.previewPercentage,
      // The API only accepts true, so a false flag is left out of the payload.
      ...(book.isLikerLandArt ? { isLikerLandArt: true } : {}),
      isPublicDomain: book.isPublicDomain,
      hasAIGeneratedContent: book.hasAiGeneratedContent,
      restrictedTerritories: book.restrictedTerritories,
      descriptionFull: book.descriptionFull?.trim() || undefined,
    })
  }

  async function processBooksSequentially(
    books: BulkUploadBook[],
    callbacks: ProcessingCallbacks & {
      onBookComplete?: (book: BulkUploadBook, success: boolean) => void
      onBatchAborted?: () => void
      shouldContinue?: () => boolean
    },
  ): Promise<{ completed: number, failed: number }> {
    let completed = 0
    let failed = 0

    for (const book of books) {
      // Check if we should continue
      if (callbacks.shouldContinue && !callbacks.shouldContinue()) {
        break
      }

      // Skip already completed books
      if (book.status === BookUploadStatus.COMPLETED) {
        completed++
        continue
      }

      const { success, isBatchFatal } = await processBook(book, callbacks)

      if (success) {
        completed++
      }
      else {
        failed++
      }

      callbacks.onBookComplete?.(book, success)

      if (isBatchFatal) {
        callbacks.onBatchAborted?.()
        break
      }

      // Small delay between books to avoid rate limiting
      await new Promise(resolve => setTimeout(resolve, 2000))
    }

    return { completed, failed }
  }

  return {
    isProcessing: readonly(isProcessing),
    currentBook: readonly(currentBook),
    currentStep: readonly(currentStep),
    processBook,
    processBooksSequentially,
    isMintTransactionConfirmed,
  }
}
