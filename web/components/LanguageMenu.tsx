'use client'

import { capture } from '@/lib/analytics'
import { LANGUAGE_COOKIE, SITE_LANGUAGES } from '@/lib/siteLanguage'

const remember = (code: string) => {
  document.cookie = `${LANGUAGE_COOKIE}=${code}; path=/; max-age=31536000; samesite=lax`
}

/** The language menu in the header. The choice is remembered for a year. */
export function LanguageMenu({ current, label }: { current: string; label: string }) {
  return (
    <select
      aria-label={label}
      value={current}
      onChange={e => {
        const to = e.target.value
        remember(to)
        capture('site_language_chosen', { from: current, to })
        window.location.href = to === 'en' ? '/' : `/${to}`
      }}
      className="h-8 w-[88px] sm:w-[112px] rounded-lg px-1.5 sm:px-2 text-[13px] cursor-pointer"
      style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--fg-muted)' }}
    >
      <option value="en">English</option>
      {Object.entries(SITE_LANGUAGES).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
    </select>
  )
}

/** Plain links to every language, which is what search engines follow. */
export function LanguageLinks({ current }: { current: string }) {
  return (
    <p>
      {[['en', 'English'], ...Object.entries(SITE_LANGUAGES)].filter(([code]) => code !== current).map(([code, name], i) => (
        <span key={code}>
          {i > 0 && ' · '}
          <a href={code === 'en' ? '/' : `/${code}`} hrefLang={code} lang={code} onClick={() => remember(code)} className="underline-offset-2 hover:underline">{name}</a>
        </span>
      ))}
    </p>
  )
}
