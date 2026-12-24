'use client'

// "Report these notes", for anyone who can see them, with or without an account.
import { useState } from 'react'
import { input, link, primary, Sheet } from '@/components/GroupUi'

export function ReportLink({ what, ...target }: { what: string; shareId?: string; inviteCode?: string }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [contact, setContact] = useState('')
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle')
  const [error, setError] = useState('')
  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    if (state === 'busy' || !reason.trim()) return
    setState('busy'); setError('')
    let code = 'failed'
    try {
      const res = await fetch('/api/reports', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...target, reason, contact }) })
      if (res.ok) { setState('sent'); return }
      code = String((await res.json().catch(() => null))?.error ?? 'failed')
    } catch { /* no connection */ }
    setState('idle')
    setError(code === 'not_found' ? 'This is not shared any more, so there is nothing left to report.'
      : code === 'rate_limited' ? 'That is a lot of reports in a short time. Email hello@demist.app instead.'
      : 'That did not send. Try again, or email hello@demist.app with the link.')
  }
  return (
    <>
      <button onClick={() => setOpen(true)} className={`${link} mt-4 -ml-1`}>Report {what}</button>
      {open && (
        <Sheet title={`Report ${what}`} onClose={() => setOpen(false)}>
          {state === 'sent' ? <p role="status" className="text-[15px] leading-relaxed">Thank you. A person at Demist will read this, normally within 2 working days. We do not tell the person who shared it who reported it.</p> : (
            <form onSubmit={send} className="space-y-4">
              <p className="text-[15px] leading-relaxed dark:text-white/75 text-gray-700">Tell us about anything unkind, unsafe or illegal, or your own material that you want removed. If someone is in danger, call 999 first.</p>
              <label className="block"><span className="block text-[14px] font-medium mb-1.5">What is wrong?</span>
                <textarea autoFocus value={reason} onChange={e => setReason(e.target.value)} maxLength={1000} rows={5} className={input} /></label>
              <label className="block"><span className="block text-[14px] font-medium mb-1.5">Your email (optional, if you want a reply)</span>
                <input type="email" autoComplete="email" value={contact} onChange={e => setContact(e.target.value)} maxLength={200} className={input} /></label>
              {error && <p role="alert" className="text-[14px] text-red-700 dark:text-red-300">{error}</p>}
              <button disabled={state === 'busy' || !reason.trim()} className={`${primary} w-full`}>{state === 'busy' ? 'Sending…' : 'Send report'}</button>
            </form>
          )}
        </Sheet>
      )}
    </>
  )
}
