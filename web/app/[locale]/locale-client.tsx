'use client'

import { useEffect } from 'react'

/** <html lang> is set once, in the root layout, so a translated page corrects it. */
export function PageLanguage({ locale }: { locale: string }) {
  useEffect(() => {
    const before = document.documentElement.lang
    document.documentElement.lang = locale
    return () => { document.documentElement.lang = before }
  }, [locale])
  return null
}
