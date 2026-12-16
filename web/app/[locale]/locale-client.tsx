'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { capture } from '@/lib/analytics'
import { createClient } from '@/lib/supabase'

/** <html lang> is set once, in the root layout, so a translated page corrects it. */
export function PageLanguage({ locale }: { locale: string }) {
  useEffect(() => {
    const before = document.documentElement.lang
    document.documentElement.lang = locale
    return () => { document.documentElement.lang = before }
  }, [locale])
  return null
}

export function StartButton({ locale, children, className, style }: {
  locale: string; children: React.ReactNode; className: string; style?: React.CSSProperties
}) {
  const router = useRouter()
  const [authed, setAuthed] = useState(false)
  useEffect(() => {
    createClient().auth.getSession().then(({ data }) => { if (data.session) setAuthed(true) })
  }, [])
  return (
    <button
      onClick={() => {
        capture('get_started_clicked', { site_language: locale })
        router.push(authed ? '/dashboard' : '/login')
      }}
      className={className}
      style={style}
    >
      {children}
    </button>
  )
}
