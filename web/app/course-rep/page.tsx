import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase-server'
import { FEATURES, featureAllowed, type FeatureState } from '@/lib/features'
import { REP_URL } from '@/lib/repPack'
import { PRO_PRICE_TEXT } from '@/lib/pricing'
import { LIMITS } from '@/lib/entitlementRules'
import { RepPack } from './rep-pack'

// For a course rep or society: words and a poster. Text: lib/repPack.ts.
export const dynamic = 'force-dynamic'

const title = 'Tell your course about Demist: a message, an email and a poster'
const description = 'For course reps and societies: a message for the course chat, an email asking a lecturer for permission, and a poster to print.'
const open = (FEATURES.rep_pack as FeatureState) === 'on'

export const metadata: Metadata = open
  ? { title, description, robots: { index: true, follow: true }, alternates: { canonical: REP_URL }, openGraph: { title, description, url: REP_URL, type: 'article' } }
  // Says nothing about itself until it is open to everyone.
  : { title: 'Demist', robots: { index: false, follow: false } }

async function allowed(): Promise<boolean> {
  if (featureAllowed('rep_pack', false)) return true
  if (!featureAllowed('rep_pack', true)) return false
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false
  const { data } = await supabase.from('profiles').select('is_internal').eq('id', user.id).maybeSingle()
  return featureAllowed('rep_pack', data?.is_internal === true)
}

export default async function CourseRepPage() {
  if (!(await allowed())) notFound()
  const muted = 'dark:text-gray-300 text-gray-700'
  return (
    <main className="min-h-dvh dark:bg-[#110B1C] bg-[#F3F0F8] dark:text-white text-gray-900 px-5 sm:px-6 py-12 sm:py-16 print:p-0 print:bg-white print:min-h-0">
      <div className="max-w-[680px] mx-auto print:max-w-none">
        <div className="print:hidden">
          <Link href="/" className="text-[11px] font-bold tracking-[0.2em] dark:text-brand-400/70 text-brand-700 uppercase">Demist, by Graceful Minds</Link>
          <h1 className="text-[30px] sm:text-[36px] font-bold tracking-tight leading-[1.15] mt-8 mb-4">Tell your course about Demist</h1>
          <p className={`text-[17px] leading-relaxed ${muted}`}>
            For course reps and societies. Ask the lecturer first, then share the message or put up the poster. Change any of the words to suit you.
          </p>
        </div>
        <RepPack />
        <section className={`print:hidden mt-12 text-[15px] leading-relaxed ${muted}`}>
          <h2 className="text-[19px] font-semibold dark:text-white text-gray-900 mb-3">If someone asks</h2>
          <ul className="list-disc pl-5 space-y-2 marker:text-brand-500/60">
            <li>The live transcript, explanations, glossary and flashcards are free. Free accounts get notes for {LIMITS.free.notesPerMonth} lectures a month.</li>
            <li>In a browser, free accounts get 3 recordings of up to 10 minutes each. The Windows app is free too, with no limit on recording.</li>
            <li>Pro writes notes for every lecture and keeps every lecture. It costs {PRO_PRICE_TEXT.monthly} a month or {PRO_PRICE_TEXT.yearly} a year.</li>
            <li>It does not replace note-takers, captioners or anything else arranged through the disability service.</li>
          </ul>
        </section>
      </div>
    </main>
  )
}
