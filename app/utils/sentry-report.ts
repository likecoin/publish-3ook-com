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

const URL_START = /^['([]*(?:[a-z][a-z\d+.-]*:\/\/|\/(?!\*)|\?(?=\S*=))/i
const QUOTED_URL = /"(?:[a-z][a-z\d+.-]*:\/\/|\/(?!\*))[^"\n]*/gi
const URL_IN_CSS = /\burl\(\s*(?:"[^"\\]*(?:\\.[^"\\]*)*|'[^'\\]*(?:\\.[^'\\]*)*|(?!["'])[^)\\]*(?:\\.[^)\\]*)*)/gis
const CSS = /[{}]|\burl\(/i
const QUERY = /[?#].*$/s
/** The fields that hold a URL alone. */
const URL_FIELD = /^(?:(?:xlink:)?href|src|action|url|url\.full|http\.(?:url|query|fragment))$/i

/** Takes the queries off a piece of a text with no space or double quote in it. */
function stripRun(run: string) {
  const at = run.search(/[?#]/)
  if (at < 0) { return run }
  const isCss = CSS.test(run)
  if (URL_START.test(run) || (!isCss && run.lastIndexOf('://', at) >= 0)) { return run.slice(0, at) }
  // Brackets and the like end a path, so that a colour after one stays. Each part is read once, however long.
  let isCut = false
  return run.replace(/[^(){};,']+|[(){};,']/g, (part) => {
    if (isCut) { return '' }
    const query = part.search(/[?#]/)
    if (query < 0 || !(part.lastIndexOf('/', query) >= 0 || /^\?[\w-]+=/.test(part.slice(query)))) { return part }
    isCut = !isCss
    return part.slice(0, query)
  })
}

/** Takes the query and the hash off a URL, or off those that stand in a text. */
export function stripQueries(text: string) {
  // A URL may have spaces in it, as in the name of a file.
  if (URL_START.test(text) && !text.includes('\n')) { return text.replace(QUERY, '') }
  return text
    .replace(URL_IN_CSS, url => url.replace(QUERY, ''))
    .replace(QUOTED_URL, url => url.replace(QUERY, ''))
    .replace(/[^\s"<>]+/g, stripRun)
}

const cleanJson = (json: string) => JSON.parse(json, (key, value) => {
  if (typeof value !== 'string') { return value }
  return URL_FIELD.test(key) ? value.replace(QUERY, '') : stripQueries(value)
})

function cleanItem([header, payload]: EnvelopeItem) {
  if (header.type === 'replay_recording') {
    // One that came compressed cannot be read, so it is not sent.
    if (typeof payload !== 'string') { throw new TypeError('RECORDING_NOT_READABLE') }
    // A line of JSON, and then the events.
    const start = payload.indexOf('\n') + 1
    const recording = payload.slice(0, start) + JSON.stringify(cleanJson(payload.slice(start)))
    return [{ ...header, length: new TextEncoder().encode(recording).length }, recording]
  }
  if (header.type === 'attachment') { return [header, payload] }
  if (typeof payload === 'string' || payload instanceof Uint8Array) { throw new TypeError('ITEM_NOT_READABLE') }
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
