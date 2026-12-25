import { sha256, toHex, fromHex, stringToHex } from 'viem'
import { getApiEndpoints } from '~/constant/api'
import type { ISCNFormData, ClassMetadata } from '~/types/iscn'
import { normalizePublicationDate } from '~/utils/publicationDate'

const getFileMimeType = (fileType: string): string => {
  switch (fileType) {
    case 'epub':
      return 'application/epub+zip'
    case 'pdf':
      return 'application/pdf'
    default:
      return 'application/octet-stream'
  }
}

export const getFileTypeFromMime = (fileType: string): string => {
  switch (fileType) {
    case 'application/epub+zip':
      return 'epub'
    case 'application/pdf':
      return 'pdf'
    case 'application/octet-stream':
    default:
      return ''
  }
}

export function useISCN({
  iscnFormData,
  iscnChainData = ref({}),
}: {
  iscnFormData: Ref<ISCNFormData>
  iscnChainData?: Ref<ClassMetadata>
}) {
  const formattedPotentialActionList = computed(() => {
    const apiEndpoints = getApiEndpoints()
    const arweaveLinkEndpoint = apiEndpoints.API_GET_ARWEAVE_V2_LINK
    if (!iscnFormData.value.downloadableUrls?.length) {
      return undefined
    }
    return {
      '@type': 'ReadAction',
      'target': iscnFormData.value.downloadableUrls.map((urlObj: { url: string, type: string, fileName: string }) => {
        const isEncrypted = urlObj.url?.startsWith(arweaveLinkEndpoint) || urlObj.url?.includes('?key=')
        return {
          '@type': 'EntryPoint',
          'contentType': getFileMimeType(urlObj.type),
          'url': urlObj.url,
          'name': urlObj.fileName,
          'encodingType': isEncrypted ? 'aes256gcm' : undefined,
        }
      }),
    }
  })

  const existingIscnData = computed<ClassMetadata>(() => iscnChainData?.value || {})

  const getAttributes = (data: ISCNFormData) => {
    const attributes = []
    if (authorSummary.value.name) {
      attributes.push({
        trait_type: 'Author',
        value: authorSummary.value.name,
      })
    }
    if (data.publisher.name) {
      attributes.push({
        trait_type: 'Publisher',
        value: data.publisher.name,
      })
    }
    const publicationDate = normalizePublicationDate(data.publicationDate)
    if (publicationDate) {
      attributes.push({
        trait_type: 'Publish Date',
        display_type: 'date',
        value: new Date(publicationDate).getTime() / 1000,
      })
    }
    return attributes.length ? attributes : undefined
  }

  const genres = computed(() => resolveBookGenres(iscnFormData.value))

  const contributors = computed(() => resolveBookContributors(iscnFormData.value))
  const authorSummary = computed(() => resolveBookAuthorSummary(iscnFormData.value))

  const payload = computed(() => ({
    ...existingIscnData.value,
    '@type': iscnFormData.value.type,
    'name': iscnFormData.value.title,
    'description': iscnFormData.value.description,
    'alternativeHeadline': iscnFormData.value.alternativeHeadline || undefined,
    'author': authorSummary.value.name,
    'authorDescription': authorSummary.value.description,
    'contributors': contributors.value.length
      ? contributors.value.map(({ description, ...entry }) => (description ? { ...entry, description } : entry))
      : undefined,
    'license':
      iscnFormData.value.license === 'Other'
        ? iscnFormData.value.customLicense
        : iscnFormData.value.license,
    'contentFingerprints': iscnFormData.value.contentFingerprints.map(
      (f: { url: string }) => f.url,
    ),
    'inLanguage': iscnFormData.value.language,
    'publisher': iscnFormData.value.publisher.name,
    'publisherDescription': iscnFormData.value.publisher.description,
    'isbn': iscnFormData.value.isbn,
    'datePublished': normalizePublicationDate(iscnFormData.value.publicationDate),
    'url': iscnFormData.value.bookInfoUrl,
    'tagsString': iscnFormData.value.tags?.join(', ') || '',
    'thumbnailUrl': iscnFormData.value.coverUrl,
    'genre': genres.value[0] || undefined,
    'genres': genres.value.length ? genres.value : undefined,
    // Actively remove legacy fields from existing metadata on update; they now
    // live in the store listing (descriptionFull) or are deprecated (hasPart).
    // Spreading existingIscnData would otherwise re-inject them.
    'descriptionFull': undefined,
    'hasPart': undefined,
    'potentialAction': formattedPotentialActionList.value,
    'attributes': getAttributes(iscnFormData.value),
  }))

  const computeISCNSalt = (msgSender: `0x${string}`) => {
    const saltData: string = formattedPotentialActionList.value?.target[0]?.url || ''
    const nonce = fromHex('0x0001', 'bytes') // 1 for book press

    const hash = sha256(stringToHex(saltData))
    const data = fromHex(hash, 'bytes').slice(0, 10)

    const msgSenderBytes = fromHex(msgSender, 'bytes')

    // Combine: msgSender (20 bytes) + nonce (2 bytes) + data (10 bytes) = 32 bytes
    const salt = new Uint8Array(32)
    salt.set(msgSenderBytes, 0)
    salt.set(nonce, 20)
    salt.set(data, 22)

    return toHex(salt)
  }

  return {
    getFileMimeType,
    getFileTypeFromMime,
    payload,
    computeISCNSalt,
  }
}
