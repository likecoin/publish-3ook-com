import type { ReviewFailure, ReviewFile } from '~/utils/docxReview'
import { completeReview, reviewFailureOf, reviewFileName, sendByXhr, UploadRefusedError, uploadResumable } from '~/utils/docxReview'
import { sleep } from '~/utils/docxToEpub'

const UPLOAD_CONCURRENCY = 3

export interface ReviewRequest { title: string, author: string, email: string, message: string }

/** Whether the team takes files here, asked of the API as it needs a bucket to put them in. */
export function useDocxReviewAvailability() {
  const { IS_DOCX_REVIEW_ENABLED } = useRuntimeConfig().public
  const apiFetch = useLikeCoApiFetch()
  const isAvailable = useState('docx-review-available', () => false)
  async function check() {
    if (!IS_DOCX_REVIEW_ENABLED || isAvailable.value) { return }
    try { isAvailable.value = (await apiFetch<{ isEnabled: boolean }>('/likernft/book/docx/review')).isEnabled === true }
    catch { /* The offer stays hidden. */ }
  }
  return { isAvailable: readonly(isAvailable), check }
}

/** Hands files over to the team: nothing leaves the browser before `submit`. */
export function useDocxReview() {
  const apiFetch = useLikeCoApiFetch()

  const isSending = ref(false)
  /** Every file has arrived, and the request is being handed in. */
  const isFinishing = ref(false)
  const percent = ref(0)
  const failure = ref<ReviewFailure | null>(null)
  const sentId = ref('')

  // A request that did not get through, gone on with at the next try, as each new one counts towards the day's limit.
  let pending: { key: string, files: ReviewFile[], id: string, uploadUrls: string[], loaded: number[] } | null = null
  let controller: AbortController | null = null

  async function upload({ files, uploadUrls, loaded }: NonNullable<typeof pending>, isResuming: boolean, signal: AbortSignal) {
    const total = files.reduce((sum, { data }) => sum + data.size, 0)
    const showProgress = () => { percent.value = Math.floor(loaded.reduce((sum, n) => sum + n, 0) * 100 / total) }
    const waiting = files.map((_, i) => i).filter(i => loaded[i]! < files[i]!.data.size)
    await Promise.all(Array.from({ length: UPLOAD_CONCURRENCY }, async () => {
      for (let i = waiting.shift(); i !== undefined; i = waiting.shift()) {
        const index = i
        const { size } = files[index]!.data
        await uploadResumable(uploadUrls[index]!, files[index]!.data, {
          send: sendByXhr,
          wait: ms => sleep(ms, signal),
          signal,
          isResuming,
          // One byte short until the reply, so that a retry looks at it again.
          onProgress: (n) => { loaded[index] = Math.min(n, size - 1); showProgress() },
        })
        loaded[index] = size
        showProgress()
      }
    }))
  }

  async function submit(files: ReviewFile[], request: ReviewRequest) {
    if (isSending.value) { return }
    const current = new AbortController()
    controller = current
    const { signal } = current
    isSending.value = true
    failure.value = null
    try {
      const key = JSON.stringify(request)
      const isResuming = pending?.key === key && pending.files === files
      if (!isResuming) {
        pending = null
        percent.value = 0
        const { id, uploadUrls } = await apiFetch<{ id: string, uploadUrls: string[] }>('/likernft/book/docx/review', {
          method: 'POST',
          body: { ...request, files: files.map(({ kind, name, data }) => ({ kind, name: reviewFileName(name), size: data.size })) },
          signal,
          retry: 0,
        })
        pending = { key, files, id, uploadUrls, loaded: files.map(() => 0) }
      }
      const { id } = pending!
      await upload(pending!, isResuming, signal)
      isFinishing.value = true
      await completeReview(
        () => apiFetch(`/likernft/book/docx/review/${id}/complete`, { method: 'POST', signal, retry: 0 }),
        ms => sleep(ms, signal),
      )
      pending = null
      sentId.value = id
    }
    catch (error) {
      current.abort()
      if (signal.reason !== CANCELLED) { failure.value = reviewFailureOf(error) }
      // Too late to call it back: the team may have it already. Sending again asks after the same request.
      else if (isFinishing.value) { failure.value = 'unsure' }
      // These uploads cannot be gone on with, so the next try starts anew.
      const isLost = error instanceof UploadRefusedError || LOST_CODES.includes(getApiErrorCode(error) ?? '')
      if (isLost) { pending = null }
    }
    finally {
      isFinishing.value = false
      isSending.value = false
    }
  }

  function cancel() { controller?.abort(CANCELLED) }
  onScopeDispose(cancel)

  function reset() {
    failure.value = null
    sentId.value = ''
  }

  return { isSending, isFinishing, percent, failure, sentId, submit, cancel, reset }
}

const CANCELLED = 'cancelled'
const LOST_CODES = ['DOCX_REVIEW_SIZE_MISMATCH', 'DOCX_REVIEW_EXPIRED', 'DOCX_REVIEW_NOT_FOUND']
