'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import { capture } from '@/lib/analytics'
import { rememberReferral } from '@/lib/referral'
import { copyError, finishCopy, rememberCopy } from '@/lib/savedCopy'
import { useFeature } from '@/lib/useFeature'
import { primary } from '@/components/GroupUi'

// "Save a copy to my Demist", under shared notes. Signed out, it goes through
// sign-up and finishes by itself on the way back.
export function SaveCopy({ shareId, refCode }: { shareId: string; refCode: string | null }) {
  const router = useRouter()
  const on = useFeature('save_copy'), lecturePage = useFeature('lecture_page')
  const [signedIn, setSignedIn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const started = useRef(false)
  // Read when the copy is ready, not when the button was pressed.
  const toLecture = useRef(false)
  useEffect(() => { toLecture.current = lecturePage }, [lecturePage])

  const save = useCallback(async (afterSignUp = false) => {
    if (started.current) return
    started.current = true
    setBusy(true); setError('')
    capture('shared_notes_copy_clicked', { signed_in: true, after_sign_up: afterSignUp })
    let code = 'offline'
    try {
      const res = await fetch('/api/notes/copy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ shareId }) })
      const j = await res.json().catch(() => null)
      if (res.ok && j?.id) { router.push(toLecture.current ? `/history/${j.id}` : `/history?session=${j.id}`); return }
      code = String(j?.error ?? 'failed')
    } catch { /* no connection */ }
    if (code === 'signed_out') setSignedIn(false)
    setError(code === 'signed_out' ? 'You have been signed out. Sign in again to save this.' : copyError(code))
    setBusy(false); started.current = false
  }, [shareId, router])

  useEffect(() => {
    if (!on) return
    void createClient().auth.getSession().then(({ data: { session } }) => {
      setSignedIn(!!session)
      if (session && finishCopy(shareId)) void save(true)
    })
    // Once, when the feature is known to be on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, shareId])

  if (!on) return null

  const press = () => {
    if (signedIn) { void save(); return }
    rememberCopy(shareId)
    if (refCode) rememberReferral(refCode)
    capture('shared_notes_copy_clicked', { signed_in: false, has_offer: !!refCode })
    router.push(`/login?next=${encodeURIComponent(`/n/${shareId}`)}`)
  }

  return (
    <div className="mt-6">
      <button onClick={press} disabled={signedIn === null || busy} className={primary}>{busy ? 'Saving…' : 'Save a copy to my Demist'}</button>
      <p className="mt-2.5 text-[14px] leading-relaxed dark:text-gray-300 text-gray-700">
        {signedIn === false
          ? 'You need a free account, with no card. Your copy is saved as soon as you are in.'
          : 'It goes into your History as notes only. It stays yours if they stop sharing.'}
      </p>
      <p role="alert" className="text-[15px] text-red-700 dark:text-red-300">{error}</p>
    </div>
  )
}
