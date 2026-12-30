export default defineNuxtPlugin((nuxtApp) => {
  // After mount, so it runs once the i18n module has settled on the URL's
  // language. Any entry URL then switches to the language saved in settings.
  onNuxtReady(async () => {
    const { locale, localeCodes, setLocale } = nuxtApp.$i18n
    const saved = getLocalePreferenceToApply(locale.value, localeCodes.value)
    if (saved) {
      await setLocale(saved as typeof locale.value)
    }
  })
})
