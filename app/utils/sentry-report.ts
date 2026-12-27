import type { Envelope, EnvelopeItem, Transport } from '@sentry/core'

/** The store fields that error reports carry, by store id; any other field is left out. */
const REPORTED_FIELDS: Record<string, string[]> = {
  'book-api': ['isShowLoginPanel', 'isRestoringSession'],
  'orders': ['isLoading'],
  'user': ['isFetchingUserLikerInfo'],
  'wallet': ['isLoginLoading'],
}

export function pickReportedState(states: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(REPORTED_FIELDS)
      .filter(([id]) => states[id])
      .map(([id, fields]) => {
        const state = states[id] as Record<string, unknown>
        return [id, Object.fromEntries(fields.map(field => [field, state[field]]))]
      }),
  )
}

const WHOLE_URL = /^(?:[a-z][a-z\d+.-]*:\/\/|\/(?!\*)|\?(?=\S*=))\S*$/i
const URL_IN_CSS = /\burl\([^)]*\)/gi
// Brackets and the like end a path, so that a match does not run on through a stylesheet.
const URL_IN_TEXT = /((?:\b[a-z][a-z\d+.-]*:\/\/|\/)[^\s"'<>?#(){};,]*)[?#][^\s"<>]*/gi

/** Takes the query and the hash off a URL, or off those that stand in a text. */
export function stripQueries(text: string) {
  if (WHOLE_URL.test(text)) { return text.replace(/[?#].*$/, '') }
  return text
    .replace(URL_IN_CSS, url => url.replace(/[?#][^"')]*/, ''))
    .replace(URL_IN_TEXT, '$1')
}

const cleanJson = (json: string) => JSON.parse(json, (_, value) => typeof value === 'string' ? stripQueries(value) : value)

function cleanItem([header, payload]: EnvelopeItem) {
  if (header.type === 'replay_recording') {
    // One that came compressed cannot be read, so it is not sent.
    if (typeof payload !== 'string') { throw new TypeError('RECORDING_NOT_READABLE') }
    // A line of JSON, and then the events.
    const start = payload.indexOf('\n') + 1
    const recording = payload.slice(0, start) + JSON.stringify(cleanJson(payload.slice(start)))
    return [{ ...header, length: new TextEncoder().encode(recording).length }, recording]
  }
  if (typeof payload === 'string' || payload instanceof Uint8Array) { return [header, payload] }
  return [header, cleanJson(JSON.stringify(payload))]
}

/** Has all that Sentry sends, replays included, go out without the queries of its URLs, or not at all. */
export function withoutQueries<Options>(makeTransport: (options: Options) => Transport) {
  return (options: Options): Transport => {
    const transport = makeTransport(options)
    return {
      ...transport,
      async send([header, items]) {
        return transport.send([header, (items as EnvelopeItem[]).map(cleanItem)] as Envelope)
      },
    }
  }
}
