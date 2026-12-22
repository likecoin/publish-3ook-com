import {
  DEFAULT_PRICE,
  MINIMAL_PRICE,
  CSV_DEFAULT_LANGUAGE,
  CSV_DEFAULT_AUTO_DELIVER,
  CSV_DEFAULT_ENABLE_DRM,
  CSV_DEFAULT_ENABLE_TTS,
  CSV_DEFAULT_TTS_LIBRARY_ONLY,
  CSV_DEFAULT_ENABLE_LIBRARY,
  CSV_DEFAULT_ENABLE_PREVIEW,
  CSV_DEFAULT_PREVIEW_PERCENTAGE,
  CSV_DEFAULT_IS_LIKER_LAND_ART,
  CSV_DEFAULT_IS_PUBLIC_DOMAIN,
  CSV_DEFAULT_HAS_AI_GENERATED_CONTENT,
  CSV_DEFAULT_EDITION_NAME,
  CSV_DEFAULT_EDITION_DESCRIPTION,
  MAX_DESCRIPTION_LENGTH,
  MAX_DESCRIPTION_FULL_LENGTH,
  BOOK_CATEGORIES,
} from '~/constant'
import type { BulkUploadBook, BulkUploadCSVRow, SerializedBulkUploadBook, BulkUploadValidationError, ValidatedProgressFields } from '~/types/bulk-upload'
import { BookUploadStatus } from '~/types/bulk-upload'
import { clampPreviewPercentage } from '~/utils/preview-cut'
import { normalizePublicationDate } from '~/utils/publicationDate'
import { parseTerritoryCodes } from '~/utils/restricted-territories'
import { resolveBookCategory } from '~/utils/bookCategory'
import { isBulkCoverUploaded, isHttpsUrl } from '~/utils/contentUri'
import { isBulkEbookUploadedInApp } from '~/utils/arweave'

// Filenames are the identity this flow matches on — CSV row against picked
// file, and the draft-file store's keys — so every comparison must fold them
// the same way or the two sides stop agreeing.
export function normalizeFilename(filename: string | undefined): string {
  return filename?.trim().toLowerCase() || ''
}

// Bytes already uploaded: nothing re-uploads them and nothing needs them on
// disk.
export function hasArweaveUploads(book: BulkUploadBook): boolean {
  return isBulkCoverUploaded(book) && isBulkEbookUploadedInApp(book)
}

// book_description is absent because either description column satisfies the
// requirement, which a per-column header check cannot express; validateBook
// enforces the pair per row instead.
export const CSV_REQUIRED_COLUMNS = ['book_title', 'author_name', 'cover_image_filename']

export const CSV_ALL_COLUMNS = [
  'book_title',
  'book_description',
  'book_description_full',
  'author_name',
  'author_description',
  'publisher',
  'publisher_description',
  'isbn',
  'publish_date',
  'list_price',
  'list_price_hkd',
  'list_price_twd',
  'tags',
  'category',
  'cover_image_filename',
  'pdf_filename',
  'epub_filename',
  'edition_name',
  'edition_description',
  'auto_deliver',
  'auto_memo',
  'enable_drm',
  'enable_tts',
  'tts_library_only',
  'enable_library',
  'enable_preview',
  'preview_percentage',
  'is_liker_land_art',
  'is_public_domain',
  'has_ai_generated_content',
  'restricted_territories',
  'language',
]

export const CSV_OPTIONAL_COLUMNS_WITH_DEFAULTS: Record<string, string> = {
  list_price: String(DEFAULT_PRICE),
  edition_name: CSV_DEFAULT_EDITION_NAME,
  edition_description: CSV_DEFAULT_EDITION_DESCRIPTION,
  auto_deliver: String(CSV_DEFAULT_AUTO_DELIVER),
  enable_drm: String(CSV_DEFAULT_ENABLE_DRM),
  enable_tts: String(CSV_DEFAULT_ENABLE_TTS),
  tts_library_only: String(CSV_DEFAULT_TTS_LIBRARY_ONLY),
  enable_library: String(CSV_DEFAULT_ENABLE_LIBRARY),
  enable_preview: String(CSV_DEFAULT_ENABLE_PREVIEW),
  preview_percentage: String(CSV_DEFAULT_PREVIEW_PERCENTAGE),
  is_liker_land_art: String(CSV_DEFAULT_IS_LIKER_LAND_ART),
  is_public_domain: String(CSV_DEFAULT_IS_PUBLIC_DOMAIN),
  has_ai_generated_content: String(CSV_DEFAULT_HAS_AI_GENERATED_CONTENT),
  language: CSV_DEFAULT_LANGUAGE,
}

// Returns undefined when the cell is absent, NaN when present-but-unparseable
// (so validateBook can flag it instead of silently dropping the override).
function parseOptionalDecimalPrice(value: string | undefined): number | undefined {
  if (!value || !value.trim()) { return undefined }
  return parseFloat(value)
}

export const CSV_RESULT_COLUMNS = [
  ...CSV_ALL_COLUMNS,
  'class_id',
  'mint_tx_hash',
  'cover_arweave_id',
  'cover_file_link',
  'book_arweave_id',
  'book_arweave_key',
  'book_arweave_link',
  'book_file_sha256',
  'status',
  'remark',
]

export function parseCSVRow(row: BulkUploadCSVRow, rowIndex: number): BulkUploadBook {
  const tags = row.tags
    ? row.tags.split(',').map(t => t.trim()).filter(Boolean)
    : []

  const parsedListPrice = parseOptionalDecimalPrice(row.list_price) ?? DEFAULT_PRICE
  const listPrice = isNaN(parsedListPrice) ? DEFAULT_PRICE : parsedListPrice
  const listPriceHKD = parseOptionalDecimalPrice(row.list_price_hkd)
  const listPriceTWD = parseOptionalDecimalPrice(row.list_price_twd)
  // Free books always opt into Plus all-you-can-read, regardless of enable_library.
  const isPlusReadingEnabled = listPrice === 0 || row.enable_library?.trim().toLowerCase() !== 'false'
  // Number() keeps decimals so clampPreviewPercentage rounds them, matching
  // the UI's percentage input.
  const rawPreviewPercentage = row.preview_percentage?.trim()
  const parsedPreviewPercentage = rawPreviewPercentage ? Number(rawPreviewPercentage) : NaN
  const previewPercentage = Number.isFinite(parsedPreviewPercentage)
    ? clampPreviewPercentage(parsedPreviewPercentage)
    : CSV_DEFAULT_PREVIEW_PERCENTAGE

  const genre = resolveBookCategory(row.category, BOOK_CATEGORIES)

  return {
    id: crypto.randomUUID(),
    rowIndex,
    title: row.book_title?.trim() || '',
    description: row.book_description?.trim() || '',
    descriptionFull: row.book_description_full?.trim() || undefined,
    authorName: row.author_name?.trim() || '',
    authorDescription: row.author_description?.trim(),
    publisher: row.publisher?.trim() || '',
    publisherDescription: row.publisher_description?.trim(),
    isbn: row.isbn?.trim(),
    publishDate: row.publish_date?.trim() || '',
    listPrice,
    listPriceHKD,
    listPriceTWD,
    tags,
    genre,
    genreSource: genre ? 'csv' : undefined,
    coverImageFilename: row.cover_image_filename?.trim() || '',
    pdfFilename: row.pdf_filename?.trim() || undefined,
    epubFilename: row.epub_filename?.trim() || undefined,
    editionName: row.edition_name?.trim() || CSV_DEFAULT_EDITION_NAME,
    editionDescription: row.edition_description?.trim() || CSV_DEFAULT_EDITION_DESCRIPTION,
    isAutoDeliver: row.auto_deliver?.trim().toLowerCase() !== 'false',
    autoMemo: row.auto_memo?.trim() || '',
    enableDRM: row.enable_drm?.trim().toLowerCase() === 'true',
    enableTTS: row.enable_tts?.trim().toLowerCase() !== 'false',
    ttsLibraryOnly: row.tts_library_only?.trim().toLowerCase() === 'true',
    isPlusReadingEnabled,
    isPreviewEnabled: row.enable_preview?.trim().toLowerCase() !== 'false',
    previewPercentage,
    isLikerLandArt: row.is_liker_land_art?.trim().toLowerCase() === 'true',
    isPublicDomain: row.is_public_domain?.trim().toLowerCase() === 'true',
    hasAiGeneratedContent: row.has_ai_generated_content?.trim().toLowerCase() === 'true',
    restrictedTerritories: parseTerritoryCodes(row.restricted_territories).codes,
    language: row.language?.trim() || CSV_DEFAULT_LANGUAGE,
    status: BookUploadStatus.PENDING,
  }
}

const VALID_BOOLEAN_VALUES = ['true', 'false', '']

export function validateBook(book: BulkUploadBook, rawRow?: BulkUploadCSVRow): BulkUploadValidationError[] {
  const errors: BulkUploadValidationError[] = []
  const { rowIndex } = book

  if (!book.title) {
    errors.push({ rowIndex, field: 'book_title', message: 'bulk_upload.error_book_title_required' })
  }

  // Either column will do: the short one is derived from the full one at publish
  // time, the same way the wizard's optional 短簡介 is.
  if (!book.description && !book.descriptionFull) {
    errors.push({ rowIndex, field: 'book_description/book_description_full', message: 'bulk_upload.error_book_description_required' })
  }

  if (book.description && book.description.length > MAX_DESCRIPTION_LENGTH) {
    errors.push({ rowIndex, field: 'book_description', message: 'bulk_upload.error_book_description_too_long', params: { maxLength: MAX_DESCRIPTION_LENGTH } })
  }

  if (book.descriptionFull && book.descriptionFull.length > MAX_DESCRIPTION_FULL_LENGTH) {
    errors.push({
      rowIndex,
      field: 'book_description_full',
      message: 'bulk_upload.error_book_description_full_too_long',
      params: { maxLength: MAX_DESCRIPTION_FULL_LENGTH },
    })
  }

  if (!book.authorName) {
    errors.push({ rowIndex, field: 'author_name', message: 'bulk_upload.error_author_name_required' })
  }

  if (book.listPrice !== 0 && book.listPrice < MINIMAL_PRICE) {
    errors.push({ rowIndex, field: 'list_price', message: 'bulk_upload.error_invalid_price', params: { minPrice: MINIMAL_PRICE } })
  }

  for (const [field, value] of [
    ['list_price_hkd', book.listPriceHKD],
    ['list_price_twd', book.listPriceTWD],
  ] as const) {
    if (value === undefined) { continue }
    if (!Number.isFinite(value) || value < 0) {
      errors.push({ rowIndex, field, message: 'bulk_upload.error_invalid_price_override' })
    }
  }

  // Setting any per-currency price triggers custom mode, which requires all 3 cells filled.
  if (rawRow) {
    const hasUSD = !!rawRow.list_price?.trim()
    const hasHKD = !!rawRow.list_price_hkd?.trim()
    const hasTWD = !!rawRow.list_price_twd?.trim()
    const isCustomMode = hasHKD || hasTWD
    if (isCustomMode && !(hasUSD && hasHKD && hasTWD)) {
      errors.push({ rowIndex, field: 'list_price/list_price_hkd/list_price_twd', message: 'bulk_upload.error_custom_pricing_all_required' })
    }
  }

  if (!book.coverImageFilename) {
    errors.push({ rowIndex, field: 'cover_image_filename', message: 'bulk_upload.error_cover_required' })
  }

  if (!book.pdfFilename && !book.epubFilename) {
    errors.push({ rowIndex, field: 'pdf_filename/epub_filename', message: 'bulk_upload.error_ebook_required' })
  }

  if (book.autoMemo && !book.isAutoDeliver) {
    errors.push({ rowIndex, field: 'auto_memo', message: 'bulk_upload.error_auto_memo_requires_auto_deliver' })
  }

  // Caught here rather than at publish time: an unparseable date only blows up
  // while building ISCN metadata, which is after the Arweave upload is paid for.
  if (book.publishDate && !normalizePublicationDate(book.publishDate)) {
    errors.push({ rowIndex, field: 'publish_date', message: 'bulk_upload.error_invalid_publish_date', params: { value: book.publishDate } })
  }

  // An unmatched cell resolves to no genre,
  // which would publish the book uncategorised without a word to the author.
  const rawCategory = rawRow?.category?.trim()
  if (rawCategory && !book.genre) {
    errors.push({ rowIndex, field: 'category', message: 'bulk_upload.error_invalid_category', params: { value: rawCategory } })
  }

  if (rawRow) {
    const { invalidCodes } = parseTerritoryCodes(rawRow.restricted_territories)
    if (invalidCodes.length) {
      errors.push({ rowIndex, field: 'restricted_territories', message: 'bulk_upload.error_invalid_territory', params: { codes: invalidCodes.join(', ') } })
    }

    // Validate boolean fields contain valid values
    for (const field of ['auto_deliver', 'enable_drm', 'enable_tts', 'tts_library_only', 'enable_library', 'enable_preview', 'is_liker_land_art', 'has_ai_generated_content', 'is_public_domain'] as const) {
      const raw = rawRow[field]
      const value = raw?.trim().toLowerCase() ?? ''
      if (value && !VALID_BOOLEAN_VALUES.includes(value)) {
        errors.push({ rowIndex, field, message: 'bulk_upload.error_invalid_boolean', params: { field, value: raw!.trim() } })
      }
    }
  }

  return errors
}

export function validateBooks(books: BulkUploadBook[]): BulkUploadValidationError[] {
  const errors: BulkUploadValidationError[] = []
  const seen = new Map<string, { rowIndex: number, field: string }>()

  for (const book of books) {
    const filenames: { name: string, field: string }[] = []
    if (book.coverImageFilename) { filenames.push({ name: book.coverImageFilename, field: 'cover_image_filename' }) }
    if (book.pdfFilename) { filenames.push({ name: book.pdfFilename, field: 'pdf_filename' }) }
    if (book.epubFilename) { filenames.push({ name: book.epubFilename, field: 'epub_filename' }) }

    for (const { name, field } of filenames) {
      const key = normalizeFilename(name)
      const existing = seen.get(key)
      if (existing) {
        errors.push({
          rowIndex: book.rowIndex,
          field,
          message: 'bulk_upload.error_duplicate_filename',
          params: { filename: name, otherRow: existing.rowIndex, otherField: existing.field },
        })
      }
      else {
        seen.set(key, { rowIndex: book.rowIndex, field })
      }
    }
  }

  return errors
}

export function serializeBook(book: BulkUploadBook): SerializedBulkUploadBook {
  return {
    id: book.id,
    rowIndex: book.rowIndex,
    title: book.title,
    description: book.description,
    descriptionFull: book.descriptionFull,
    authorName: book.authorName,
    authorDescription: book.authorDescription,
    publisher: book.publisher,
    publisherDescription: book.publisherDescription,
    isbn: book.isbn,
    publishDate: book.publishDate,
    listPrice: book.listPrice,
    listPriceHKD: book.listPriceHKD,
    listPriceTWD: book.listPriceTWD,
    tags: book.tags,
    genre: book.genre,
    genreSource: book.genreSource,
    coverImageFilename: book.coverImageFilename,
    pdfFilename: book.pdfFilename,
    epubFilename: book.epubFilename,
    fileNamespace: book.fileNamespace,
    editionName: book.editionName,
    editionDescription: book.editionDescription,
    isAutoDeliver: book.isAutoDeliver,
    autoMemo: book.autoMemo,
    enableDRM: book.enableDRM,
    enableTTS: book.enableTTS,
    ttsLibraryOnly: book.ttsLibraryOnly,
    isPlusReadingEnabled: book.isPlusReadingEnabled,
    isPreviewEnabled: book.isPreviewEnabled,
    previewPercentage: book.previewPercentage,
    isLikerLandArt: book.isLikerLandArt,
    isPublicDomain: book.isPublicDomain,
    hasAiGeneratedContent: book.hasAiGeneratedContent,
    restrictedTerritories: book.restrictedTerritories,
    language: book.language,
    status: book.status,
    error: book.error,
    detectedFileType: book.detectedFileType,
    coverArweaveId: book.coverArweaveId,
    coverFileLink: book.coverFileLink,
    coverIpfsHash: book.coverIpfsHash,
    bookArweaveId: book.bookArweaveId,
    bookArweaveKey: book.bookArweaveKey,
    bookArweaveLink: book.bookArweaveLink,
    bookIpfsHash: book.bookIpfsHash,
    bookFileSHA256: book.bookFileSHA256,
    classId: book.classId,
    mintTxHash: book.mintTxHash,
  }
}

export function deserializeBook(serialized: SerializedBulkUploadBook): BulkUploadBook {
  return {
    ...serialized,
    restrictedTerritories: serialized.restrictedTerritories ?? [],
    coverFile: undefined,
    pdfFile: undefined,
    epubFile: undefined,
  }
}

const ARWEAVE_ID_REGEX = /^[a-zA-Z0-9_-]{43}$/
const TX_HASH_REGEX = /^0x[a-fA-F0-9]{64}$/
const SHA256_REGEX = /^[a-fA-F0-9]{64}$/

export function validateProgressFieldFormats(row: BulkUploadCSVRow): ValidatedProgressFields {
  const result: ValidatedProgressFields = {}

  if (row.cover_arweave_id && ARWEAVE_ID_REGEX.test(row.cover_arweave_id)) {
    result.coverArweaveId = row.cover_arweave_id
  }

  if (isHttpsUrl(row.cover_file_link)) {
    result.coverFileLink = row.cover_file_link!.trim()
  }

  if (row.book_arweave_id && ARWEAVE_ID_REGEX.test(row.book_arweave_id)) {
    result.bookArweaveId = row.book_arweave_id
  }

  if (row.book_arweave_key && row.book_arweave_key.trim()) {
    result.bookArweaveKey = row.book_arweave_key.trim()
  }

  if (isHttpsUrl(row.book_arweave_link)) {
    result.bookArweaveLink = row.book_arweave_link!.trim()
  }

  if (row.book_file_sha256 && SHA256_REGEX.test(row.book_file_sha256.trim())) {
    result.bookFileSHA256 = row.book_file_sha256.trim().toLowerCase()
  }

  if (row.class_id && row.class_id.startsWith('0x')) {
    result.classId = row.class_id
  }

  if (row.mint_tx_hash && TX_HASH_REGEX.test(row.mint_tx_hash)) {
    result.mintTxHash = row.mint_tx_hash
  }

  return result
}

export async function generateResultCSV(books: BulkUploadBook[]): Promise<void> {
  const { stringify: csvStringify } = await import('csv-stringify/browser/esm/sync')
  const { saveAs } = await import('file-saver')

  const rows = books.map(book => [
    book.title,
    book.description,
    book.descriptionFull || '',
    book.authorName,
    book.authorDescription || '',
    book.publisher,
    book.publisherDescription || '',
    book.isbn || '',
    book.publishDate || '',
    book.listPrice,
    book.listPriceHKD ?? '',
    book.listPriceTWD ?? '',
    book.tags.join(','),
    book.genre || '',
    book.coverImageFilename,
    book.pdfFilename || '',
    book.epubFilename || '',
    book.editionName,
    book.editionDescription || '',
    book.isAutoDeliver ? 'true' : 'false',
    book.autoMemo,
    book.enableDRM ? 'true' : 'false',
    book.enableTTS ? 'true' : 'false',
    book.ttsLibraryOnly ? 'true' : 'false',
    book.isPlusReadingEnabled ? 'true' : 'false',
    book.isPreviewEnabled ? 'true' : 'false',
    book.previewPercentage,
    book.isLikerLandArt ? 'true' : 'false',
    book.isPublicDomain ? 'true' : 'false',
    book.hasAiGeneratedContent ? 'true' : 'false',
    book.restrictedTerritories.join(','),
    book.language,
    book.classId || '',
    book.mintTxHash || '',
    book.coverArweaveId || '',
    book.coverFileLink || '',
    book.bookArweaveId || '',
    book.bookArweaveKey || '',
    book.bookArweaveLink || '',
    book.bookFileSHA256 || '',
    book.status,
    book.error || '',
  ])

  const csvContent = csvStringify(rows, {
    header: true,
    columns: CSV_RESULT_COLUMNS,
  })

  const bom = '\uFEFF'
  const blob = new Blob([bom + csvContent], { type: 'text/csv;charset=utf-8;' })
  saveAs(blob, `bulk-upload-result-${new Date().toISOString().slice(0, 10)}.csv`)
}

export function getStatusColor(status: BookUploadStatus): 'success' | 'error' | 'neutral' | 'info' {
  switch (status) {
    case BookUploadStatus.COMPLETED:
      return 'success'
    case BookUploadStatus.FAILED:
      return 'error'
    case BookUploadStatus.PENDING:
      return 'neutral'
    default:
      return 'info'
  }
}
