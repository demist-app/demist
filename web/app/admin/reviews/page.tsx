import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { adminOnly } from '@/lib/siteAdmin'
import { PendingReview } from './pending-review'
import { ReviewForm } from './review-form'

// Where the owner approves reviews sent in at /review, and writes up ones he
// has been sent another way. A 404 to anyone else.
export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Reviews', robots: { index: false, follow: false } }

export default async function ReviewsAdmin() {
  const admin = await adminOnly()
  if (!admin) notFound()
  const { data, error } = await admin.from('testimonials').select('id, quote, name, detail, shown, pending, has_account, created_at').order('created_at', { ascending: false })
  if (error) throw new Error(`testimonials: ${error.code} ${error.message}`)
  const pending = data.filter(r => r.pending)
  const saved = data.filter(r => !r.pending)
  return (
    <main className="min-h-dvh px-5 py-10">
      <div className="max-w-xl mx-auto space-y-5">
        <h1 className="text-[26px] font-bold">Reviews</h1>
        <p className="text-[14px]" style={{ color: 'var(--fg-muted)' }}>Anyone can send one in at <a href="/review" className="underline underline-offset-2">demist.app/review</a>. Nothing they send is shown until you approve it.</p>
        <h2 className="text-[19px] font-semibold">Waiting for you ({pending.length})</h2>
        {pending.map(r => <PendingReview key={r.id} review={r} />)}
        <h2 className="text-[19px] font-semibold pt-4">Add one yourself</h2>
        <p className="text-[14px]" style={{ color: 'var(--fg-muted)' }}>Type it word for word. The newest is shown first.</p>
        <ReviewForm />
        <h2 className="text-[19px] font-semibold pt-4">Saved ({saved.length})</h2>
        {saved.map(r => <ReviewForm key={r.id} review={r} />)}
      </div>
    </main>
  )
}
