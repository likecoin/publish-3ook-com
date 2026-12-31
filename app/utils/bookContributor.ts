// Import-free so `node --test` can run it.

export const BOOK_AUTHOR_ROLE = 'author'

// What goes on chain, so the order is the menu's and the names never change.
export const BOOK_CONTRIBUTOR_ROLES = [
  BOOK_AUTHOR_ROLE,
  'translator',
  'editor',
  'illustrator',
  'photographer',
  'foreword',
  'proofreader',
  'narrator',
  'other',
] as const

export interface BookContributor {
  name: string
  role: string
  description: string
}

function toText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function toContributor(entry: unknown, role?: string): BookContributor {
  if (typeof entry === 'string') {
    return { name: entry.trim(), role: role || BOOK_AUTHOR_ROLE, description: '' }
  }
  const { name, role: ownRole, description } = (entry || {}) as Record<string, unknown>
  const known = (BOOK_CONTRIBUTOR_ROLES as readonly string[]).includes(toText(ownRole))
  return {
    name: toText(name),
    role: role || (known ? toText(ownRole) : 'other'),
    description: toText(description),
  }
}

interface BookPeopleInput {
  author?: unknown
  contributors?: unknown
  language?: string
}

// Everyone credited on a book, from chain metadata or a form.
// A book from before the list existed has its lone `author` instead.
export function resolveBookContributors(input: BookPeopleInput): BookContributor[] {
  const listed = (Array.isArray(input.contributors) ? input.contributors : [])
    .map(entry => toContributor(entry))
    .filter(entry => entry.name)
  if (listed.length) { return listed }
  const author = toContributor(input.author, BOOK_AUTHOR_ROLE)
  return author.name ? [author] : []
}

// Chinese books list names with 、; a comma would read as a foreign name's own.
export function joinBookContributorNames(names: string[], language?: string): string {
  return names.join(language?.toLowerCase().startsWith('zh') ? '、' : ', ')
}

// Everyone who is not an author, as one line for a read-only summary.
export function listOtherBookContributors(
  form: BookPeopleInput,
  getRoleLabel: (role: string) => string,
): string {
  return joinBookContributorNames(
    resolveBookContributors(form)
      .filter(entry => entry.role !== BOOK_AUTHOR_ROLE)
      .map(entry => `${entry.name} (${getRoleLabel(entry.role)})`),
    form.language,
  )
}

// The single `author` older readers know: every author's name on one line.
export function summarizeBookAuthors(
  contributors: BookContributor[],
  language?: string,
): { name: string, description: string } {
  const authors = contributors.filter(entry => entry.role === BOOK_AUTHOR_ROLE)
  return {
    name: joinBookContributorNames(authors.map(entry => entry.name), language),
    description: authors.map(entry => entry.description).filter(Boolean).join('\n\n'),
  }
}

// What every reader of a form's author should use: the stored `author` goes
// stale when the language changes, and is missing the list's later edits.
export function resolveBookAuthorSummary(form: BookPeopleInput): { name: string, description: string } {
  return summarizeBookAuthors(resolveBookContributors(form), form.language)
}
