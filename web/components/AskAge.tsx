'use client'

// The date of birth, asked when someone is about to share with other people.
// Unlike AgeCheck this cannot be skipped: the server refuses without it
// (lib/sharingRules.ts).
import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { reportWriteFailure } from '@/lib/analytics'
import { MINIMUM_AGE, meetsMinimumAge } from '@/lib/age'
import { DateOfBirthInput } from '@/components/DateOfBirthInput'
import { primary } from '@/components/GroupUi'

export const AGE_SAVED = 'demist-age-saved'

export function AskAge({ onDone }: { onDone: () => void }) {
  const [dob, setDob] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Answered in the other place it is asked (AgeCheck), on this same screen.
  useEffect(() => { window.addEventListener(AGE_SAVED, onDone); return () => window.removeEventListener(AGE_SAVED, onDone) }, [onDone])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy || !dob) return
    if (meetsMinimumAge(dob) !== true) { setError(`Shared notes and groups are for people aged ${MINIMUM_AGE} and over.`); return }
    setBusy(true); setError('')
    const sb = createClient()
    const { data: { session } } = await sb.auth.getSession()
    const { data, error: e2 } = session ? await sb.from('profiles').update({ date_of_birth: dob }).eq('id', session.user.id).select('id') : { data: null, error: null }
    setBusy(false)
    if (reportWriteFailure('ask_age.save', e2) || !data?.length) { setError('That was not saved. Check your connection and try again.'); return }
    onDone()
  }
  return (
    <form onSubmit={save} className="space-y-4">
      <p className="text-[15px] leading-relaxed dark:text-white/75 text-gray-700">Shared notes and groups are for people aged {MINIMUM_AGE} and over, so we need your date of birth once. Your classmates never see it.</p>
      <DateOfBirthInput idPrefix="share-dob" compact value={dob} onChange={v => { setDob(v); setError('') }} />
      {error && <p role="alert" className="text-[14px] text-red-700 dark:text-red-300">{error}</p>}
      <button disabled={busy || !dob} className={`${primary} w-full`}>{busy ? 'Saving…' : 'Continue'}</button>
    </form>
  )
}
