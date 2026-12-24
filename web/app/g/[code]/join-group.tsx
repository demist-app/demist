'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import { capture } from '@/lib/analytics'
import { rememberReferral } from '@/lib/referral'
import { forgetGroup, groupAction, groupError, rememberGroup, SHOWN_NAME_MAX } from '@/lib/groups'
import Link from 'next/link'
import { AskAge } from '@/components/AskAge'
import { input, link, primary, Sheet } from '@/components/GroupUi'

export function JoinGroup({ code, refCode }: { code: string; refCode: string | null }) {
  const router = useRouter()
  const [signedIn, setSignedIn] = useState<boolean | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [askAge, setAskAge] = useState(false)

  useEffect(() => {
    capture('group_invite_viewed', {})
    void createClient().auth.getSession().then(({ data: { session } }) => {
      setSignedIn(!!session)
      // They are here now, so nothing needs to bring them back.
      if (session) forgetGroup()
    })
  }, [])

  const join = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (busy) return
    if (!signedIn) {
      // Remembered through sign-up and the first questions (components/GroupReturn).
      rememberGroup(code)
      if (refCode) rememberReferral(refCode)
      capture('group_invite_signup_clicked', {})
      router.push(`/login?next=${encodeURIComponent(`/g/${code}`)}`)
      return
    }
    setBusy(true); setError('')
    const { data, error: err } = await groupAction<{ id: string }>('join', { code, shownName: name })
    if (data) router.replace(`/groups/${data.id}`)
    else if (err === 'age_unknown') { setAskAge(true); setBusy(false) }
    else { setError(err === 'not_open' ? 'Groups are not open to everyone yet. Keep this link: it will work when they are.' : groupError(err ?? '')); setBusy(false) }
  }

  return (
    <>
    <form onSubmit={join} className="mt-8">
      {signedIn && (
        <label className="block mb-4">
          <span className="block text-[14px] font-medium mb-1.5">Your name in this group (optional)</span>
          <input value={name} onChange={e => setName(e.target.value)} maxLength={SHOWN_NAME_MAX} placeholder="A classmate" className={input} />
          <span className="block text-[14px] dark:text-gray-300 text-gray-700 mt-1.5">Use a first name or nickname. You can leave the group whenever you like, for example if anything makes you uncomfortable.</span>
        </label>
      )}
      {error && <p role="alert" className="text-[15px] mb-4 text-red-700 dark:text-red-300">{error}</p>}
      <button disabled={signedIn === null || busy} className={`${primary} px-7 py-4 text-[15px]`}>{busy ? 'Joining…' : signedIn === false ? 'Sign up free to join' : 'Join the group'}</button>
      <p className="mt-4 text-[14px] leading-relaxed dark:text-gray-300 text-gray-700">
        {signedIn === false ? 'Free, with no card needed. You can read the notes without recording anything yourself.' : 'Joining does not share anything of yours. You choose what to add.'}
      </p>
      <p className="mt-1 text-[14px]"><Link href="/terms#sharing" className={`${link} -ml-1`}>Rules for sharing and groups</Link></p>
    </form>
    {askAge && <Sheet title="Your date of birth" onClose={() => setAskAge(false)}><AskAge onDone={() => { setAskAge(false); void join() }} /></Sheet>}
    </>
  )
}
