import type { Metadata } from 'next'
import Link from 'next/link'
import { cache } from 'react'
import { createAdminClient } from '@/lib/supabaseAdmin'
import { NotesSignup } from './notes-signup'

// Lecture notes a student shared with their classmates (migration 047, made
// by app/api/notes/share). Not indexed: the link is for the people it was sent
// to, and the notes are of someone's lecture. Nothing here names who shared it.
export const dynamic = 'force-dynamic'

type Section = { heading: string; points: string[] }
type Shared = { id: string; title: string; sections: Section[]; reminders: string[]; ref_code: string | null; created_at: string }

const load = cache(async (id: string): Promise<Shared | null> => {
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(id)) return null
  const { data } = await createAdminClient()
    .from('shared_notes').select('id, title, sections, reminders, ref_code, created_at').eq('id', id).maybeSingle()
  if (!data) return null
  const sections = Array.isArray(data.sections)
    ? (data.sections as unknown[]).flatMap(s => {
        const o = s as { heading?: unknown; points?: unknown }
        const points = Array.isArray(o?.points) ? o.points.filter((p): p is string => typeof p === 'string') : []
        return points.length ? [{ heading: typeof o.heading === 'string' ? o.heading : '', points }] : []
      })
    : []
  const reminders = Array.isArray(data.reminders) ? (data.reminders as unknown[]).filter((r): r is string => typeof r === 'string') : []
  return { ...(data as Omit<Shared, 'sections' | 'reminders'>), sections, reminders }
})

export async function generateMetadata(props: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await props.params
  const n = await load(id)
  const title = n ? `${n.title}: lecture notes` : 'Lecture notes'
  const description = 'Lecture notes shared from Demist, which writes your lecture down live and writes your notes when it ends.'
  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: { title, description, type: 'article' },
  }
}

export default async function SharedNotesPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  const n = await load(id)
  const date = n ? new Date(n.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : ''

  return (
    <main className="min-h-dvh dark:bg-[#110B1C] bg-[#F3F0F8] dark:text-white text-gray-900 px-5 sm:px-6 py-12 sm:py-16">
      <div className="max-w-[680px] mx-auto">
        <Link href="/" className="text-[11px] font-bold tracking-[0.2em] dark:text-brand-400/70 text-brand-700 uppercase">
          Demist, by Graceful Minds
        </Link>

        {!n ? (
          <>
            <h1 className="text-[28px] font-bold tracking-tight leading-[1.15] mt-8 mb-4">These notes are no longer shared</h1>
            <p className="text-[17px] leading-relaxed dark:text-gray-300 text-gray-700 mb-8">
              The person who shared them has stopped sharing, or the link is not complete. Ask them to send it again.
            </p>
            <NotesSignup refCode={null} shareId={null} />
          </>
        ) : (
          <>
            <p className="text-[12px] font-semibold tracking-[0.12em] uppercase text-gray-500 mt-8">Lecture notes · shared {date}</p>
            <h1 className="text-[28px] sm:text-[32px] font-bold tracking-tight leading-[1.15] mt-2 mb-6">{n.title}</h1>

            <article className="rounded-2xl border dark:border-white/[0.08] border-black/[0.08] dark:bg-white/[0.03] bg-white px-5 sm:px-7 py-6">
              <div className="space-y-5">
                {n.sections.map((s, i) => (
                  <section key={i}>
                    {s.heading && <h2 className="text-[17px] font-semibold dark:text-white/90 text-gray-900 mb-1.5">{s.heading}</h2>}
                    <ul className="space-y-1.5 list-disc pl-5 marker:text-brand-500/60">
                      {s.points.map((p, j) => <li key={j} className="text-[15px] leading-relaxed dark:text-white/80 text-gray-800">{p}</li>)}
                    </ul>
                  </section>
                ))}
              </div>
              {n.reminders.length > 0 && (
                <div className="mt-6 rounded-xl border dark:border-brand-500/20 border-brand-200 dark:bg-brand-500/[0.05] bg-brand-50/60 px-4 py-3">
                  <h2 className="text-[13px] font-semibold dark:text-brand-300 text-brand-700 mb-1">Dates and reminders, in the lecturer&rsquo;s words</h2>
                  <ul className="space-y-1 list-disc pl-4">
                    {n.reminders.map((r, i) => <li key={i} className="text-[14px] leading-relaxed dark:text-white/75 text-gray-800">{r}</li>)}
                  </ul>
                </div>
              )}
              <p className="text-[12px] text-gray-500 mt-5">
                Made automatically from a transcript of the lecture. Check anything important against your course materials.
              </p>
            </article>

            <NotesSignup refCode={n.ref_code} shareId={n.id} />
          </>
        )}
      </div>
    </main>
  )
}
