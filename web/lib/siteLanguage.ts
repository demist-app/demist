// Which language the home page is shown in. Separate from landingLocales.ts so
// proxy.ts, which runs on every visit to "/", does not carry all the copy.

/** Every language with a home page besides English, with its own name. */
export const SITE_LANGUAGES: Record<string, string> = {
  fr: 'Français', es: 'Español', it: 'Italiano', de: 'Deutsch', pt: 'Português',
  nl: 'Nederlands', pl: 'Polski', el: 'Ελληνικά', tr: 'Türkçe', ro: 'Română',
}
export const LOCALES = Object.keys(SITE_LANGUAGES)
/** Remembers a choice made in the language menu, which always wins. */
export const LANGUAGE_COOKIE = 'demist_site_lang'

const BASE = 'https://www.demist.app'
/** hreflang links, the same set on every version of the page. */
export const LANGUAGE_ALTERNATES: Record<string, string> = {
  en: BASE,
  ...Object.fromEntries(LOCALES.map(l => [l, `${BASE}/${l}`])),
  'x-default': BASE,
}

/**
 * The language to show someone arriving at the home page, or null for English.
 * Their browser's FIRST language decides: a Greek student who also reads
 * English has Greek first, and someone in France with an English browser does
 * not want French. Search engines send no language, so they always get English.
 */
export function landingFor(acceptLanguage: string | null, chosen?: string): string | null {
  if (chosen) return LOCALES.includes(chosen) ? chosen : null
  const first = (acceptLanguage ?? '').split(',')[0].split(';')[0].trim().toLowerCase().split('-')[0]
  return LOCALES.includes(first) ? first : null
}
