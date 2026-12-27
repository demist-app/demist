import type { Metadata } from 'next'
import Link from 'next/link'
import { BrandMark } from '@/components/BrandMark'
import { SendReview } from './send-review'

// Open to anyone. What is sent waits at /admin/reviews until it is approved.
export const metadata: Metadata = {
  title: 'Leave a review',
  description: 'Tell other students what Demist is like to use.',
  robots: { index: false, follow: true },
  alternates: { canonical: 'https://www.demist.app/review' },
}

export default function ReviewPage() {
  return (
    <main className="min-h-dvh px-5 py-10 sm:py-16" style={{ background: 'var(--bg)', color: 'var(--fg)' }}>
      <div className="max-w-xl mx-auto">
        <Link href="/" aria-label="Demist home" className="inline-block"><BrandMark /></Link>
        <h1 className="text-[30px] font-bold tracking-tight mt-8 mb-2">How is Demist for you?</h1>
        <p className="text-[15px] leading-relaxed mb-6" style={{ color: 'var(--fg-muted)' }}>Good or bad, in your own words. We read every review before it goes on the website.</p>
        <SendReview />
      </div>
    </main>
  )
}
