import { BrowserClient, Scope, defaultStackParser, getClient, makeFetchTransport } from '@sentry/nuxt'
import { version as epubPackage } from '@likecoin/docx-to-epub/package.json'
import type { InddErrorReason } from '~/utils/indd-convert'
import { getInddErrorReason, isUntestedVersion, readInddVersion } from '~/utils/indd-convert'
import { isZip } from '~/utils/idmlFile'
import { InddConversionError } from '~/utils/indd-worker-run'
import type { InddReportInput, InddStep } from '~/utils/inddFailure'
import { createErrorId, describeInddRun, describeProblem, isEventAlone, onlyListed } from '~/utils/inddFailure'

export interface InddFailure {
  id: string
  step: InddStep
  reason: InddErrorReason
  /** For support where no record was sent. */
  details: string
  /** Undefined while the record is being sent. */
  isRecorded?: boolean
}

interface InddRun {
  step: InddStep
  indd?: File | null
  pdf?: File | null
}

const SEND_TIMEOUT_MS = 5000

/** Sends one record through a client of its own, so that it holds what is listed and no more. Resolves to whether Sentry took it. */
async function send(own: ReturnType<typeof describeInddRun>, content: { message: string } | { exception: object }): Promise<boolean> {
  const site = getClient()?.getOptions()
  if (!site?.dsn) { return false }
  let isTaken = false
  const client = new BrowserClient({
    dsn: site.dsn,
    release: site.release,
    environment: site.environment,
    integrations: [],
    transport: (options) => {
      const transport = makeFetchTransport(options)
      return { ...transport, send: envelope => isEventAlone(envelope) ? transport.send(envelope) : Promise.resolve({}) }
    },
    stackParser: defaultStackParser,
    sendDefaultPii: false,
    sendClientReports: false,
    enableMetrics: false,
    beforeSend: (event, hint) => onlyListed(event, hint, own),
  })
  client.on('afterSendEvent', (_event, { statusCode = 0 }) => { isTaken = statusCode >= 200 && statusCode < 300 })
  const scope = new Scope()
  scope.setClient(client)
  client.captureEvent(content, {}, scope)
  await client.close(SEND_TIMEOUT_MS)
  return isTaken
}

export function useInddFailure(page: InddReportInput['page']) {
  const { app } = useRuntimeConfig()

  async function record(id: string, run: InddRun, reason?: InddErrorReason, problem?: ReturnType<typeof describeProblem>) {
    const { step, indd, pdf } = run
    const version = indd ? await readInddVersion(indd) : null
    const own = describeInddRun(id, {
      page, step, reason, version, epubPackage, problem,
      isZip: !!indd && await isZip(indd),
      fileSize: indd?.size,
      pdfSize: pdf?.size,
      site: app.buildId,
      userAgent: navigator.userAgent,
    })
    if (!problem) { return send(own, { message: 'INDD of an untested version converted' }) }
    return send(own, {
      exception: {
        values: [{
          type: problem.name,
          value: problem.message,
          // Only what this site runs, so that no line of anything else is taken for a place in the code.
          stacktrace: { frames: defaultStackParser(problem.stack).filter(({ filename }) => filename?.startsWith(window.location.origin)) },
        }],
      },
    })
  }

  /** Records a failure and tells what to show of it, at once; `isRecorded` follows. */
  function report(error: unknown, run: InddRun): InddFailure {
    const thrown = error instanceof Error ? error : new Error(String(error))
    const problem = describeProblem(thrown)
    const reason = thrown instanceof InddConversionError ? thrown.reason : getInddErrorReason(thrown.message)
    const failure = reactive<InddFailure>({
      id: createErrorId(),
      step: run.step,
      reason,
      details: [run.step, reason, `${problem.name}: ${problem.message}`].join(' / '),
    })
    record(failure.id, run, reason, problem)
      .catch(() => false)
      .then((isTaken) => { failure.isRecorded = isTaken })
    return failure
  }

  /** Records that an INDD of a version few files were tried of was converted. */
  async function noteUntested(indd: File) {
    try {
      if (isUntestedVersion(await readInddVersion(indd))) { await record(createErrorId(), { step: 'convert', indd }) }
    }
    catch { /* Not worth a word: the file was converted. */ }
  }

  return { report, noteUntested }
}
