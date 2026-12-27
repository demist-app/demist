'use client'

import { useState, useTransition } from 'react'
import type { Testimonial } from '@/lib/testimonials'
import { deleteReview, saveReview, type Result } from './actions'

const EMPTY = { quote: '', name: '', detail: '', shown: true }

export function ReviewForm({ review }: { review?: Testimonial & { shown: boolean } }) {
  const [v, setV] = useState(review ? { quote: review.quote, name: review.name, detail: review.detail ?? '', shown: review.shown } : EMPTY)
  const [result, setResult] = useState<Result | null>(null)
  const [sure, setSure] = useState(false)
  const [busy, start] = useTransition()
  const field = 'w-full rounded-xl px-4 py-3 text-[16px]'
  const box = { background: 'var(--bg)', border: '1px solid var(--border-strong)' }

  // Not a form action: React empties the form after one, even when saving failed.
  const save = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    start(async () => {
      const r = await saveReview(null, data).catch(() => ({ ok: false, message: 'It did not save. Check your connection and try again.', at: 0 }))
      setResult(r)
      if (r.ok && !review) setV(EMPTY)
    })
  }
  const remove = () => {
    if (!sure) return setSure(true)
    start(async () => setResult(await deleteReview(review!.id).catch(() => ({ ok: false, message: 'It was not deleted. Try again.', at: 0 }))))
  }

  return (
    <form onSubmit={save} className="rounded-2xl p-5 space-y-3" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
      {review && <input type="hidden" name="id" value={review.id} />}
      <label className="block text-[14px] font-medium">Review
        <textarea name="quote" required maxLength={1000} rows={4} className={`${field} mt-1`} style={box} value={v.quote} onChange={e => setV({ ...v, quote: e.target.value })} />
      </label>
      <label className="block text-[14px] font-medium">Name
        <input name="name" required maxLength={80} className={`${field} mt-1`} style={box} value={v.name} onChange={e => setV({ ...v, name: e.target.value })} />
      </label>
      <label className="block text-[14px] font-medium">Course or university (optional)
        <input name="detail" maxLength={120} placeholder="medical student" className={`${field} mt-1`} style={box} value={v.detail} onChange={e => setV({ ...v, detail: e.target.value })} />
      </label>
      <label className="flex items-center gap-2 py-2 text-[14px]">
        <input type="checkbox" name="shown" className="w-5 h-5" checked={v.shown} onChange={e => setV({ ...v, shown: e.target.checked })} />
        Show on the website (they have agreed to it)
      </label>
      <div className="flex items-center gap-3">
        <button disabled={busy} className="px-5 py-3 rounded-xl text-[15px] font-semibold text-white disabled:opacity-50" style={{ background: 'var(--accent-solid)' }}>{busy ? 'Working…' : review ? 'Save' : 'Add review'}</button>
        {review && <button type="button" disabled={busy} onClick={remove} className="px-4 py-3 text-[14px] underline underline-offset-4">{sure ? 'Tap again to delete' : 'Delete'}</button>}
      </div>
      <p role="status" className="text-[14px]" style={{ color: result?.ok === false ? '#C2410C' : 'var(--fg-muted)' }}>{result?.message}</p>
    </form>
  )
}
