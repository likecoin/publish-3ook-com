import type { InddErrorReason } from './indd-convert'

export type InddStep = 'convert' | 'pdf' | 'read' | 'build'
type InddPage = 'indd-to-epub' | 'indd-to-idml'

export interface InddVersion { major: number, minor: number }

/** The indd-utils revision and the last patch that `app/wasm/indd/` was built from; a test compares them with `wasm/indd/`. */
export const INDD_CONVERTER_VERSION = '368a72e+0004'

export interface InddReportInput {
  page: InddPage
  step: InddStep
  /** Left out where the conversion succeeded. */
  reason?: InddErrorReason
  fileSize?: number
  pdfSize?: number
  version?: InddVersion | null
  epubPackage: string
  site: string
  userAgent: string
  /** What went wrong, without what may come from the book. */
  problem?: { name: string, message: string }
}

// Without letters and digits that look alike, as people read these out.
const ID_CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'

export function createErrorId(random: Uint8Array = crypto.getRandomValues(new Uint8Array(8))): string {
  return `INDD-${Array.from(random, byte => ID_CHARS[byte % ID_CHARS.length]).join('')}`
}

const MESSAGE_MAX_CHARS = 300

/**
 * An error's message without what may come from the book: the `names` given, all that is quoted,
 * and all that is not ASCII.
 */
export function scrubMessage(message: string, names: string[] = []): string {
  let text = message
  for (const name of names.map(one => one.trim()).filter(({ length }) => length > 2).sort((a, b) => b.length - a.length)) {
    text = text.replaceAll(name, '…')
  }
  return text
    // Up to the last quote mark, as what is quoted may hold others.
    .replace(/(["'`]).*\1/gs, '…')
    .replace(/[^\x20-\x7E]+/g, '…')
    .slice(0, MESSAGE_MAX_CHARS)
}

function levelOf(reason?: InddErrorReason): 'info' | 'warning' | 'error' {
  if (!reason) { return 'info' }
  return reason === 'not_indd' ? 'warning' : 'error'
}

/** What is recorded of a run, as tags to search by and a context to read. */
export function describeInddRun(id: string, input: InddReportInput) {
  const { page, step, reason, fileSize, pdfSize, version, epubPackage, site, userAgent, problem } = input
  const inddVersion = version ? `${version.major}.${version.minor}` : 'unknown'
  return {
    level: levelOf(reason),
    // What has no reason of its own is told apart by its message, whose numbers differ from book to book.
    fingerprint: ['indd', step, reason ?? 'untested-version', inddVersion, ...(reason === 'other' && problem ? [problem.name, problem.message.replace(/\d+/g, '#')] : [])],
    tags: {
      'error_id': id,
      'indd.page': page,
      'indd.step': step,
      'indd.result': reason ?? 'converted',
      'indd.version': inddVersion,
      'indd.converter': INDD_CONVERTER_VERSION,
      'indd.epub_package': epubPackage,
      'indd.site': site,
    },
    contexts: { indd: { file_bytes: fileSize, pdf_bytes: pdfSize } },
    // Sentry reads the browser and the system from this.
    request: { headers: { 'User-Agent': userAgent } },
  }
}

/** Whether an envelope holds one event and nothing else. */
export function isEventAlone([, items]: { 1: readonly unknown[] } & readonly unknown[]): boolean {
  const [item, ...others] = items as [{ type?: string }][]
  return !others.length && item?.[0].type === 'event'
}

const LISTED_FIELDS = ['event_id', 'timestamp', 'platform', 'message', 'exception', 'release', 'environment', 'sdk', 'debug_meta'] as const

/** The last step before a record is sent: only the fields listed go out, with what this page put in, and no attachment does. */
export function onlyListed<Event extends object>(event: Event, hint: { attachments?: unknown[] }, own: ReturnType<typeof describeInddRun>): Event {
  hint.attachments = []
  const kept = Object.fromEntries(LISTED_FIELDS.filter(key => key in event).map(key => [key, event[key as keyof Event]]))
  return { ...kept, ...own } as Event
}
