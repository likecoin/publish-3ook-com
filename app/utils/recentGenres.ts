// Per wallet, because the app can switch wallets and a publisher's shelf is
// per wallet — one account's back catalogue says nothing about another's.
const RECENT_GENRES_KEY_PREFIX = 'publish_recent_genres:'

export const MAX_RECENT_GENRES = 3

function storageKey(wallet: string): string {
  return `${RECENT_GENRES_KEY_PREFIX}${wallet.toLowerCase()}`
}

export function loadRecentGenres(wallet: string): string[] {
  if (!wallet) { return [] }
  try {
    const stored = localStorage.getItem(storageKey(wallet))
    if (!stored) { return [] }
    const parsed: unknown = JSON.parse(stored)
    if (!Array.isArray(parsed)) { return [] }
    return parsed.filter((value): value is string => typeof value === 'string')
  }
  catch (error) {
    // eslint-disable-next-line no-console
    console.warn('Failed to read recent genres from localStorage:', error)
    return []
  }
}

// Called once the genres are known to have been published, so the list records what
// the author actually committed to rather than what they browsed past.
export function rememberRecentGenres(wallet: string, genres: string[]): void {
  if (!wallet || !genres.length) { return }
  const next = [...genres, ...loadRecentGenres(wallet).filter(value => !genres.includes(value))]
    .slice(0, MAX_RECENT_GENRES)
  try {
    localStorage.setItem(storageKey(wallet), JSON.stringify(next))
  }
  catch (error) {
    // eslint-disable-next-line no-console
    console.warn('Failed to save recent genres to localStorage:', error)
  }
}
