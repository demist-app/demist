'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase'
import { capture } from '@/lib/analytics'
import { rememberReferral } from '@/lib/referral'

// The invitation under shared notes. A classmate who signs up from here is the
// sharer's referral (migration 045): Pro for their first 30 days, and a month
// for the sharer once they record a lecture. The code is only remembered when
// they press the button, so reading the notes commits nobody to anything.
export function NotesSignup({ refCode, shareId }: { refCode: string | null; shareId: string | null }) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null)

  useEffect(() => {
    capture('shared_notes_viewed', { found: !!shareId, has_offer: !!refCode })
    createClient().auth.getSession().then(({ data: { session } }) => setSignedIn(!!session))
  }, [shareId, refCode])

  const button = 'inline-block px-7 py-4 rounded-2xl bg-brand-600 hover:brightness-[1.1] text-white font-semibold text-[15px] text-center transition-all active:scale-[0.97]'

  if (signedIn) {
    return (
      <div className="mt-8">
        <Link href="/dashboard" onClick={() => capture('shared_notes_cta_clicked', { signed_in: true })} className={button}>Go to Demist</Link>
      </div>
    )
  }

  return (
    <div className="mt-8 rounded-2xl border dark:border-brand-500/25 border-brand-200 dark:bg-brand-500/[0.07] bg-brand-50 px-5 sm:px-7 py-6">
      <h2 className="text-[20px] font-bold tracking-tight mb-2">Get notes like these for your own lectures</h2>
      <p className="text-[15px] leading-relaxed dark:text-gray-300 text-gray-700 mb-5">
        Demist writes your lecture down as it happens, explains difficult words as the lecturer says them, and writes
        notes like these when the lecture ends.{refCode ? ' Sign up from this page and Pro is free for your first 30 days, no card needed.' : ' Free to start, no card needed.'}
      </p>
      <Link
        href="/login"
        onClick={() => {
          if (refCode) rememberReferral(refCode)
          capture('shared_notes_cta_clicked', { signed_in: false, has_offer: !!refCode })
        }}
        className={button}
      >
        Get my own notes free
      </Link>
    </div>
  )
}
