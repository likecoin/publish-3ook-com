import { knownMessage } from './inddMessages.ts'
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
  /** Whether the file was a zip, as an IDML is, which is not converted. */
  isZip?: boolean
  fileSize?: number
  pdfSize?: number
  version?: InddVersion | null
  epubPackage: string
  site: string
  userAgent: string
  problem?: ReturnType<typeof describeProblem>
}

// Without letters and digits that look alike, as people read these out.
const ID_CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'

export function createErrorId(random: Uint8Array = crypto.getRandomValues(new Uint8Array(8))): string {
  return `INDD-${Array.from(random, byte => ID_CHARS[byte % ID_CHARS.length]).join('')}`
}

export interface InddProblem { name: string, message: string, stack?: string }

const MESSAGE_LEFT_OUT = '(message left out, as its sentence is not a known one)'

/** What is told of an error: its message only where the sentence is known, as another may quote the book. */
export function describeProblem({ name, message, stack = '' }: InddProblem) {
  const known = knownMessage(message)
  return {
    name: /^\w{1,40}$/.test(name) ? name : 'Error',
    message: known?.text ?? MESSAGE_LEFT_OUT,
    sentence: known?.sentence,
    // A stack begins with the message.
    stack: stack.replace(message, () => ''),
  }
}

function levelOf(reason?: InddErrorReason): 'info' | 'warning' | 'error' {
  if (!reason) { return 'info' }
  return reason === 'not_indd' ? 'warning' : 'error'
}

/** What is recorded of a run, as tags to search by and a context to read. */
export function describeInddRun(id: string, input: InddReportInput) {
  const { page, step, reason, isZip, fileSize, pdfSize, version, epubPackage, site, userAgent, problem } = input
  const inddVersion = version ? `${version.major}.${version.minor}` : 'unknown'
  return {
    level: levelOf(reason),
    // What has no reason of its own is told apart by its sentence, or by where it happened, as Sentry does by default.
    fingerprint: ['indd', step, reason ?? 'untested-version', isZip ? 'zip' : inddVersion, ...(reason === 'other' && problem ? [problem.name, problem.sentence ?? '{{ default }}'] : [])],
    tags: {
      'error_id': id,
      'indd.page': page,
      'indd.step': step,
      'indd.result': reason ?? 'converted',
      'indd.file': isZip ? 'zip' : 'indd',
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
