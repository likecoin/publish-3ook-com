// Import-free so `node --test` can run it.

export const MAX_BOOK_GENRES = 3

interface BookCategoryNames {
  value: string
  zh: string
}

export function getBookCategoryName(category: BookCategoryNames, locale: string): string {
  return locale.startsWith('zh') ? category.zh : category.value
}

// The menu name of a stored value; a value the list has dropped shows as stored.
export function getBookCategoryLabel(
  value: string,
  categories: readonly BookCategoryNames[],
  locale: string,
): string {
  const category = categories.find(entry => entry.value === value)
  return category ? getBookCategoryName(category, locale) : value
}

// A cell may name the stored value or either menu name, whatever language the page is in.
// A comma is no separator, since one value is itself "Mind, Body, Spirit".
export function resolveBookCategory(
  input: string | undefined,
  categories: readonly BookCategoryNames[],
): string | undefined {
  const key = input?.trim().toLowerCase()
  if (!key) { return undefined }
  return categories.find(category => (
    category.value.toLowerCase() === key
    || category.zh === key
  ))?.value
}

/**
 * A book's categories, primary first, deduped and capped.
 *
 * `genre` is the primary and wins the first slot: the bookstore-drift staging and
 * older drafts write it alone, so a `genres` list that disagrees is the stale one.
 * It swaps with a later entry of the same value, so putting the old primary back
 * restores the original order.
 */
export function resolveBookGenres(
  input: { genre?: string, genres?: unknown },
  max = MAX_BOOK_GENRES,
): string[] {
  const genres: string[] = []
  for (const entry of Array.isArray(input.genres) ? input.genres : []) {
    const value = typeof entry === 'string' ? entry.trim() : ''
    if (value && !genres.includes(value)) { genres.push(value) }
  }
  const primary = (input.genre || '').trim()
  if (primary && genres[0] !== primary) {
    const index = genres.indexOf(primary)
    if (index > 0) { genres[index] = genres[0] as string }
    genres[0] = primary
  }
  return genres.slice(0, max)
}
