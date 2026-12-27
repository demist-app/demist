'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { sendReview } from './actions'

export function SendReview() {
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, start] = useTransition()
  const thanks = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (sent) thanks.current?.focus() }, [sent])
  const field = 'w-full rounded-xl px-4 py-3 text-[16px] mt-1'
  const box = { background: 'var(--bg)', border: '1px solid var(--border-strong)' }
  const card = { background: 'var(--surface)', border: '1px solid var(--border)' }

  // Not a form action: React empties the form after one, even when sending failed.
  const send = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    setError('')
    start(async () => {
      const r = await sendReview(data).catch(() => ({ ok: false, message: 'It did not send. Check your connection and try again.' }))
      if (r.ok) setSent(true)
      else setError(r.message)
    })
  }

  if (sent) return (
    <div className="rounded-2xl p-6" style={card}>
      <h2 ref={thanks} tabIndex={-1} className="text-[19px] font-semibold mb-1 outline-none">Thank you, that’s sent.</h2>
      <p className="text-[15px] leading-relaxed" style={{ color: 'var(--fg-muted)' }}>We’ll read it before it goes on the website.</p>
      <Link href="/" className="inline-block mt-4 text-[15px] underline underline-offset-4">Back to Demist</Link>
    </div>
  )

  return (
    <form onSubmit={send} className="ph-no-capture relative rounded-2xl p-5 sm:p-6 space-y-4" style={card}>
      <label className="block text-[15px] font-medium">Your review
        <textarea name="quote" required maxLength={1000} rows={6} className={field} style={box} />
      </label>
      <label className="block text-[15px] font-medium">Name to show
        <input name="name" required maxLength={80} autoComplete="given-name" placeholder="First name is enough" className={field} style={box} />
      </label>
      <label className="block text-[15px] font-medium">Course or university (optional)
        <input name="detail" maxLength={120} placeholder="Second-year nursing" className={field} style={box} />
      </label>
      <div aria-hidden className="absolute w-px h-px overflow-hidden" style={{ left: -9999 }}>
        <label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>
      <label className="flex items-start gap-3 text-[14px] leading-relaxed">
        <input type="checkbox" name="agree" required className="w-5 h-5 mt-0.5 shrink-0" />
        <span>I’m 16 or over, I’ve used Demist, and you can show this review with my name and course.</span>
      </label>
      <button disabled={busy} className="w-full sm:w-auto px-6 py-3 rounded-xl text-[15px] font-semibold text-white disabled:opacity-50" style={{ background: 'var(--accent-solid)' }}>{busy ? 'Sending…' : 'Send review'}</button>
      <p role="alert" className="text-[14px] empty:hidden" style={{ color: '#C2410C' }}>{error}</p>
      <p className="text-[13px] leading-relaxed" style={{ color: 'var(--fg-muted)' }}>Changed your mind? Email <a href="mailto:hello@demist.app" className="underline underline-offset-2">hello@demist.app</a> and we’ll remove it. See our <Link href="/privacy" className="underline underline-offset-2">privacy policy</Link>.</p>
    </form>
  )
}
