'use client'

import { useState, useTransition } from 'react'
import { approveReview, deleteReview, type Result } from './actions'

export interface Pending { id: string; quote: string; name: string; detail: string | null; has_account: boolean; created_at: string }

/** A review someone sent in, word for word, with the two things to do with it. */
export function PendingReview({ review: r }: { review: Pending }) {
  const [result, setResult] = useState<Result | null>(null)
  const [sure, setSure] = useState(false)
  const [busy, start] = useTransition()
  const run = (action: (id: string) => Promise<Result>) => start(async () =>
    setResult(await action(r.id).catch(() => ({ ok: false, message: 'That did not work. Check your connection and try again.', at: 0 }))))

  return (
    <article className="rounded-2xl p-5 space-y-3" style={{ background: 'var(--surface)', border: '1px solid var(--border-strong)' }}>
      <p className="text-[16px] leading-relaxed whitespace-pre-line break-words">“{r.quote}”</p>
      <p className="text-[14px] break-words"><span className="font-semibold">{r.name}</span>{r.detail ? `, ${r.detail}` : ''}</p>
      <p className="text-[13px]" style={{ color: 'var(--fg-muted)' }}>
        Sent {new Date(r.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Europe/London' })}. {r.has_account ? 'They were signed in to Demist.' : 'They were not signed in, so check it is genuine.'}
      </p>
      <div className="flex items-center gap-3">
        <button disabled={busy} onClick={() => run(approveReview)} className="px-5 py-3 rounded-xl text-[15px] font-semibold text-white disabled:opacity-50" style={{ background: 'var(--accent-solid)' }}>{busy ? 'Working…' : 'Approve'}</button>
        <button disabled={busy} onClick={() => sure ? run(deleteReview) : setSure(true)} className="px-4 py-3 text-[14px] underline underline-offset-4">{sure ? 'Tap again to delete' : 'Delete'}</button>
      </div>
      <p role="status" className="text-[14px] empty:hidden" style={{ color: result?.ok === false ? '#C2410C' : 'var(--fg-muted)' }}>{result?.message}</p>
    </article>
  )
}
