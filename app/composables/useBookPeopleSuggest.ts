export interface BookPeopleSuggestion {
  name: string
  // The newest description an existing book gave this name; empty when none did.
  description: string
  count: number
}

export type BookPeopleType = 'author' | 'publisher'

// Authors and publishers of books already on the store, matched by part of a name.
export async function fetchBookPeopleSuggestions(
  type: BookPeopleType,
  q: string,
): Promise<BookPeopleSuggestion[]> {
  const apiFetch = useLikeCoApiFetch()
  const { list } = await apiFetch<{ list: BookPeopleSuggestion[] }>(
    '/likernft/book/metadata/people',
    { query: { type, q } },
  )
  return list
}
