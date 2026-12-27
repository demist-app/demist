'use client'

// Offer emails: on only for people who said yes, or who were told about them
// at sign-up and did not say no (lib/emailPrefs.ts, marketing_emails). Until
// 27 December 2026 the privacy policy said we send none, so nobody from
// before then gets one without choosing it here.

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { capture } from '@/lib/analytics'
import { ageFromDob } from '@/lib/age'

async function save(on: boolean, from: string): Promise<boolean> {
  const { error } = await createClient().auth.updateUser({ data: { marketing_emails: on, marketing_choice_at: new Date().toISOString() } })
  if (!error) capture('offer_emails_toggled', { on, from })
  return !error
}

function useOfferEmails() {
  const [on, setOn] = useState<boolean | null>(null)
  useEffect(() => {
    void (async () => {
      const sb = createClient()
      const { data } = await sb.auth.getUser()
      if (!data.user?.email) return
      // We send none to under 18s, so do not offer them either.
      const { data: p } = await sb.from('profiles').select('date_of_birth').eq('id', data.user.id).maybeSingle()
      const age = ageFromDob(p?.date_of_birth as string | null)
      if (age !== null && age < 18) return
      setOn(data.user.user_metadata?.marketing_emails === true)
    })().catch(() => {})
  }, [])
  return [on, setOn] as const
}

export function OfferEmailsToggle() {
  const [on, setOn] = useOfferEmails()
  if (on === null) return null
  const toggle = async () => { setOn(!on); if (!await save(!on, 'profile')) setOn(on) }
  return (
    <div>
      <label className="text-[12px] text-gray-600 mb-1.5 block">Offers and news</label>
      <button
        onClick={toggle}
        role="switch"
        aria-checked={on}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl text-left dark:bg-white/[0.05] bg-[#F8F6FB] border dark:border-white/[0.08] border-black/[0.13]"
      >
        <span className="text-[13px] dark:text-white/80 text-gray-700">Email me offers on Pro and news about Demist</span>
        <span aria-hidden className={`shrink-0 w-10 h-6 rounded-full p-0.5 transition-colors ${on ? 'bg-brand-600' : 'dark:bg-white/[0.15] bg-black/[0.15]'}`}>
          <span className={`block w-5 h-5 rounded-full bg-white transition-transform ${on ? 'translate-x-4' : ''}`} />
        </span>
      </button>
      <p className="text-[12px] text-gray-500 mt-1.5">At most one a week. Every one has a link to stop them.</p>
    </div>
  )
}

/** On the founders' price card, for people who have not chosen yet. */
export function PriceReminderButton() {
  const [on, setOn] = useOfferEmails()
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle')
  if (state === 'done') return <p className="text-[12px] dark:text-white/60 text-gray-600 mt-2" role="status">Done. You can turn this off in Profile or from any email.</p>
  if (on !== false) return null
  return (
    <button
      onClick={async () => { const ok = await save(true, 'founders_card'); setState(ok ? 'done' : 'failed'); if (ok) setOn(true) }}
      className="mt-2 text-[12px] text-left dark:text-brand-300 text-brand-700 underline underline-offset-2"
    >
      {state === 'failed' ? 'That did not save. Try again' : 'Email me before the price goes up, and about other offers'}
    </button>
  )
}
