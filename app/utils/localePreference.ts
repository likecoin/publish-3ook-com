// The language a person picked in settings, kept apart from the i18n cookie:
// that cookie is rewritten on every page load with the URL's language, so a
// stale `/en/...` link would otherwise overwrite the choice.
const LOCALE_PREFERENCE_KEY = 'publish_locale_preference'

export function loadLocalePreference(): string {
  try {
    return localStorage.getItem(LOCALE_PREFERENCE_KEY) || ''
  }
  catch {
    return ''
  }
}

export function saveLocalePreference(locale: string): void {
  try {
    localStorage.setItem(LOCALE_PREFERENCE_KEY, locale)
  }
  catch {}
}

// The saved language when it is supported and differs from the current one.
export function getLocalePreferenceToApply(
  current: string,
  supported: readonly string[],
  saved = loadLocalePreference(),
): string {
  return saved && saved !== current && supported.includes(saved) ? saved : ''
}
