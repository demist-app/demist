import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { adminOnly } from '@/lib/siteAdmin'
import { ReviewForm } from './review-form'

// Where the owner writes up reviews he has been sent. A 404 to anyone else.
export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Reviews', robots: { index: false, follow: false } }

export default async function ReviewsAdmin() {
  const admin = await adminOnly()
  if (!admin) notFound()
  const { data, error } = await admin.from('testimonials').select('id, quote, name, detail, shown').order('created_at', { ascending: false })
  if (error) throw new Error(`testimonials: ${error.code} ${error.message}`)
  return (
    <main className="min-h-dvh px-5 py-10">
      <div className="max-w-xl mx-auto space-y-5">
        <h1 className="text-[26px] font-bold">Reviews</h1>
        <p className="text-[14px]" style={{ color: 'var(--fg-muted)' }}>Type them word for word. The newest is shown first.</p>
        <ReviewForm />
        <h2 className="text-[19px] font-semibold pt-4">Saved ({data.length})</h2>
        {data.map(r => <ReviewForm key={r.id} review={r} />)}
      </div>
    </main>
  )
}
