import type { EbookType } from '~/utils/ebookType'

export enum BookUploadStatus {
  PENDING = 'pending',
  UPLOADING_FILES = 'uploading',
  FILES_UPLOADED = 'files_uploaded',
  CREATING_NFT = 'creating_nft',
  NFT_CREATED = 'nft_created',
  MINTING = 'minting',
  MINTED = 'minted',
  LISTING = 'listing',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

export type BulkUploadGenreSource = 'csv' | 'ai' | 'manual'

export interface BulkUploadCSVRow {
  book_title: string
  book_description: string
  book_description_full?: string
  author_name: string
  author_description?: string
  publisher?: string
  publisher_description?: string
  isbn?: string
  publish_date?: string
  list_price?: string
  list_price_hkd?: string
  list_price_twd?: string
  tags?: string
  category?: string
  cover_image_filename: string
  pdf_filename?: string
  epub_filename?: string
  edition_name?: string
  edition_description?: string
  auto_deliver?: string
  auto_memo?: string
  enable_drm?: string
  enable_tts?: string
  tts_library_only?: string
  enable_library?: string
  enable_preview?: string
  preview_percentage?: string
  is_liker_land_art?: string
  is_public_domain?: string
  has_ai_generated_content?: string
  restricted_territories?: string
  language?: string
  // Resume fields (from result CSV)
  class_id?: string
  mint_tx_hash?: string
  cover_arweave_id?: string
  cover_file_link?: string
  book_arweave_id?: string
  book_arweave_key?: string
  book_arweave_link?: string
  book_file_sha256?: string
  status?: string
  remark?: string
}

export interface BulkUploadBook {
  id: string
  rowIndex: number
  // CSV fields
  title: string
  description: string
  descriptionFull?: string
  authorName: string
  authorDescription?: string
  publisher: string
  publisherDescription?: string
  isbn?: string
  publishDate?: string
  listPrice: number
  // Per-currency override (decimal units, e.g. 35 for HK$35). undefined means use tier conversion.
  listPriceHKD?: number
  listPriceTWD?: number
  tags: string[]
  // A BOOK_CATEGORIES value; sessions saved before the column existed lack it.
  genre?: string
  // A CSV category is the author's own pick, so only the others stay editable in review.
  genreSource?: BulkUploadGenreSource
  coverImageFilename: string
  pdfFilename?: string
  epubFilename?: string
  // Prefixes this book's keys in the bulk file store; absent until files are picked.
  fileNamespace?: string
  editionName: string
  editionDescription?: string
  isAutoDeliver: boolean
  autoMemo: string
  enableDRM: boolean
  // Text-to-speech (audio narration); maps to inverse of listing `hideAudio`.
  enableTTS: boolean
  // Maps to listing `isAudioPlusReadingOnly`; ignored unless enableTTS and isPlusReadingEnabled are both true.
  ttsLibraryOnly: boolean
  // Plus Library membership; maps to listing `isPlusReadingEnabled`.
  isPlusReadingEnabled: boolean
  // Free preview of the first N% for logged-in readers.
  isPreviewEnabled: boolean
  previewPercentage: number
  // One-way listing flag that only batch mode can switch on: it is sent only when true.
  isLikerLandArt: boolean
  isPublicDomain: boolean
  hasAiGeneratedContent: boolean
  // Valid codes only; validateBook reports the rest from the raw cell.
  restrictedTerritories: string[]
  language: string
  // Runtime state
  status: BookUploadStatus
  error?: string
  // File references (for matching)
  coverFile?: File
  pdfFile?: File
  epubFile?: File
  detectedFileType?: EbookType
  // Progress tracking (persisted for resume)
  coverArweaveId?: string
  coverFileLink?: string
  coverIpfsHash?: string
  bookArweaveId?: string
  bookArweaveKey?: string
  bookArweaveLink?: string
  bookIpfsHash?: string
  bookFileSHA256?: string
  classId?: string
  mintTxHash?: string
}

export interface SerializedBulkUploadBook {
  id: string
  rowIndex: number
  title: string
  description: string
  descriptionFull?: string
  authorName: string
  authorDescription?: string
  publisher: string
  publisherDescription?: string
  isbn?: string
  publishDate?: string
  listPrice: number
  listPriceHKD?: number
  listPriceTWD?: number
  tags: string[]
  genre?: string
  genreSource?: BulkUploadGenreSource
  coverImageFilename: string
  pdfFilename?: string
  epubFilename?: string
  // Prefixes this book's keys in the bulk file store; absent until files are picked.
  fileNamespace?: string
  editionName: string
  editionDescription?: string
  isAutoDeliver: boolean
  autoMemo: string
  enableDRM: boolean
  enableTTS: boolean
  ttsLibraryOnly: boolean
  isPlusReadingEnabled: boolean
  isPreviewEnabled: boolean
  previewPercentage: number
  isLikerLandArt: boolean
  isPublicDomain: boolean
  hasAiGeneratedContent: boolean
  // Absent from sessions saved before the column existed.
  restrictedTerritories?: string[]
  language: string
  status: BookUploadStatus
  error?: string
  // Progress tracking
  detectedFileType?: EbookType
  coverArweaveId?: string
  coverFileLink?: string
  coverIpfsHash?: string
  bookArweaveId?: string
  bookArweaveKey?: string
  bookArweaveLink?: string
  bookIpfsHash?: string
  bookFileSHA256?: string
  classId?: string
  mintTxHash?: string
}

export interface BulkUploadSession {
  sessionId: string
  createdAt: string
  books: SerializedBulkUploadBook[]
  currentIndex: number
}

export interface BulkUploadValidationError {
  rowIndex: number
  field: string
  message: string
  params?: Record<string, string | number>
}

export interface ValidatedProgressFields {
  coverArweaveId?: string
  coverFileLink?: string
  bookArweaveId?: string
  bookArweaveKey?: string
  bookArweaveLink?: string
  bookFileSHA256?: string
  classId?: string
  mintTxHash?: string
}
