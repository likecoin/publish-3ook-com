import DOMPurify from 'dompurify'
import { readUploadBlob } from '~/utils/arweave'

export function escapeHtml(text = '') {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function sanitizeHtml(html: string) {
  return DOMPurify.sanitize(html)
}

export async function getFileInfo(file: Blob) {
  const fileBytes = await readUploadBlob(file)
  const [fileSHA256, ipfsHash] = await Promise.all([
    digestFileSHA256(fileBytes),
    calculateIPFSHash(Buffer.from(fileBytes)),
  ])
  return {
    fileBytes,
    fileSHA256,
    ipfsHash,
  }
}
