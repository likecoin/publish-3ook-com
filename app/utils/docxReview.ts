import { getApiErrorCode, isSignInNeeded } from './apiError.ts'
import { isTransientError } from './docxToEpub.ts'
import { isRateLimitError } from './genreSuggestQueue.ts'

// What an author hands over when asking the team to look at a conversion.
export interface ReviewFile {
  kind: 'docx' | 'cover' | 'pdf' | 'epub' | 'details'
  name: string
  data: Blob
}

const MB = 1024 * 1024
// The API holds to the same limits.
export const REVIEW_LIMITS = { fileBytes: 300 * MB, totalBytes: 600 * MB, docx: 60 }
export const REVIEW_MESSAGE_MAX = 5000

export type ReviewProblem = 'file_size' | 'total_size' | 'file_count' | 'no_docx'

export function reviewProblem(files: ReviewFile[]): ReviewProblem | null {
  if (files.some(({ data }) => data.size > REVIEW_LIMITS.fileBytes)) { return 'file_size' }
  if (files.reduce((sum, { data }) => sum + data.size, 0) > REVIEW_LIMITS.totalBytes) { return 'total_size' }
  const docx = files.filter(({ kind }) => kind === 'docx').length
  // There are no files at all until the form is opened.
  if (files.length && !docx) { return 'no_docx' }
  return docx > REVIEW_LIMITS.docx ? 'file_count' : null
}

/** Those with anything in them: the API turns down a whole request for one empty file, and an empty one tells the team nothing. */
export function filesWithContent(files: ReviewFile[]): ReviewFile[] {
  return files.filter(({ data }) => data.size > 0)
}

export function isEmail(text: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text.trim())
}

/** The API takes names of 255 characters; the end is kept for its extension. */
export function reviewFileName(name: string): string {
  return name.length > 255 ? name.slice(-255) : name
}

export interface UploadReply { status: number, range: string | null }
export type SendUpload = (url: string, init: {
  headers: Record<string, string>
  body?: Blob
  signal?: AbortSignal
  onProgress?: (loaded: number) => void
}) => Promise<UploadReply>

// An upload URL is as good as a password, so an error never says which it was.
export class UploadRefusedError extends Error {
  constructor(status: number) { super(`UPLOAD_REFUSED_${status}`) }
}

const MAX_TRIES = 5
const isDone = (status: number) => status === 200 || status === 201
const isPassing = (status: number) => status === 408 || status === 429 || status >= 500

/** Sends a file to a resumable upload URL, going on from what has arrived after a broken connection. */
export async function uploadResumable(url: string, data: Blob, { send, wait, signal, onProgress, isResuming = false }: {
  send: SendUpload
  wait: (ms: number) => Promise<void>
  signal?: AbortSignal
  onProgress?: (loaded: number) => void
  isResuming?: boolean
}): Promise<void> {
  for (let attempt = 0; attempt < MAX_TRIES; attempt += 1) {
    if (attempt) { await wait(1000 * 2 ** (attempt - 1)) }
    signal?.throwIfAborted()
    try {
      let from = 0
      if (attempt || isResuming) {
        const state = await send(url, { headers: { 'Content-Range': `bytes */${data.size}` }, signal })
        if (isDone(state.status)) { return onProgress?.(data.size) }
        if (isPassing(state.status)) { continue }
        if (state.status !== 308) { throw new UploadRefusedError(state.status) }
        const arrived = Number(/-(\d+)$/.exec(state.range ?? '')?.[1] ?? -1) + 1
        from = arrived < data.size ? arrived : 0
      }
      const { status } = await send(url, {
        headers: from ? { 'Content-Range': `bytes ${from}-${data.size - 1}/${data.size}` } : {},
        body: from ? data.slice(from) : data,
        signal,
        onProgress: loaded => onProgress?.(Math.min(data.size, from + loaded)),
      })
      if (isDone(status)) { return onProgress?.(data.size) }
      if (status !== 308 && !isPassing(status)) { throw new UploadRefusedError(status) }
    }
    catch (error) {
      if (error instanceof UploadRefusedError || signal?.aborted) { throw error }
    }
  }
  throw new Error('UPLOAD_FAILED')
}

// XMLHttpRequest, as fetch tells nothing of how far an upload is.
export const sendByXhr: SendUpload = (url, { headers, body, signal, onProgress }) => new Promise((resolve, reject) => {
  const xhr = new XMLHttpRequest()
  xhr.open('PUT', url)
  for (const [name, value] of Object.entries(headers)) { xhr.setRequestHeader(name, value) }
  xhr.upload.onprogress = ({ loaded }) => onProgress?.(loaded)
  // Only a 308 lets the page read it, and Chrome warns about any other.
  xhr.onload = () => resolve({ status: xhr.status, range: xhr.status === 308 ? xhr.getResponseHeader('Range') : null })
  xhr.onerror = () => reject(new Error('UPLOAD_FAILED'))
  xhr.onabort = () => reject(new DOMException('Aborted', 'AbortError'))
  signal?.addEventListener('abort', () => xhr.abort(), { once: true })
  xhr.send(body)
})

const SENDING_CODE = 'DOCX_REVIEW_SENDING'
// The API lets another request take over after five minutes, and takes ten of these a minute.
const SENDING_WAIT_MS = 10 * 1000
const SENDING_WAITS_MAX = 33
const EMAIL_FAILED_CODE = 'DOCX_REVIEW_EMAIL_FAILED'

/** Hands the request in. Where an earlier try is still being sent, waits to hear how it ends. */
export async function completeReview(complete: () => Promise<unknown>, wait: (ms: number) => Promise<void>) {
  for (let waits = 0; ; waits += 1) {
    try { return await complete() }
    catch (error) {
      const code = getApiErrorCode(error)
      // Once it is known to be under way, a break of the network says nothing of how it ends.
      const isPassing = waits > 0 && code !== EMAIL_FAILED_CODE && (isTransientError(error) || isRateLimitError(error))
      if (waits >= SENDING_WAITS_MAX || (code !== SENDING_CODE && !isPassing)) { throw error }
      await wait(SENDING_WAIT_MS)
    }
  }
}

export type ReviewFailure = 'quota' | 'permission' | 'wallet' | 'off' | 'sending' | 'unsure' | 'failed'

export function reviewFailureOf(error: unknown): ReviewFailure {
  if (isSignInNeeded(error)) { return 'permission' }
  switch (getApiErrorCode(error)) {
    case 'DAILY_QUOTA_EXCEEDED': return 'quota'
    case 'WALLET_NOT_SET':
    case 'LIKE_WALLET_NOT_SUPPORTED': return 'wallet'
    case 'DOCX_REVIEW_NOT_CONFIGURED': return 'off'
    case SENDING_CODE: return 'sending'
    default: return 'failed'
  }
}
