import type { Metadata } from 'next'
import Link from 'next/link'
import { createAdminClient } from '@/lib/supabaseAdmin'
import { FEATURES, type FeatureState } from '@/lib/features'
import type { NotesSection } from '@/lib/lectureNotes'
import { ReportLink } from '@/components/ReportLink'
import { JoinGroup } from './join-group'

// A study group's invite (migration 048). Shows enough to recognise the group
// (its name, how many people, the headings of the latest notes) and nothing
// else: no names and no notes until someone joins. Not indexed.
export const dynamic = 'force-dynamic'
export const metadata: Metadata = {
  title: 'Join a study group',
  description: 'Lecture notes shared by people on your course.',
  robots: { index: false, follow: false },
}

export default async function InvitePage(props: { params: Promise<{ code: string }>; searchParams: Promise<{ from?: string | string[] }> }) {
  const { code } = await props.params
  const { from } = await props.searchParams
  const refCode = typeof from === 'string' && /^[a-z0-9]{6,12}$/.test(from) ? from : null
  const db = createAdminClient()
  const { data: g } = (FEATURES.groups as FeatureState) !== 'off' && /^[A-Za-z0-9_-]{16,40}$/.test(code)
    ? await db.from('study_groups').select('id, name, study_group_members(count)').eq('invite_code', code).is('hidden_at', null).maybeSingle()
    : { data: null }
  const { data: latest } = g
    ? await db.from('group_lectures').select('title, group_contributions(sections)').eq('group_id', g.id).is('hidden_at', null).order('held_at', { ascending: false }).limit(1).maybeSingle()
    : { data: null }
  const headings = [...new Set(((latest?.group_contributions ?? []) as { sections: NotesSection[] }[]).flatMap(c => c.sections.map(s => s.heading)).filter(Boolean))].slice(0, 6)
  const people = (g?.study_group_members as { count: number }[] | undefined)?.[0]?.count ?? 1

  return (
    <main className="min-h-dvh dark:bg-[#110B1C] bg-[#F3F0F8] dark:text-white text-gray-900 px-5 sm:px-6 py-12 sm:py-16">
      <div className="max-w-[600px] mx-auto">
        <Link href="/" className="text-[11px] font-bold tracking-[0.2em] dark:text-brand-400/70 text-brand-700 uppercase">Demist, by Graceful Minds</Link>
        {!g ? (
          <>
            <h1 className="text-[28px] font-bold tracking-tight leading-[1.15] mt-8 mb-4">This invite link does not work</h1>
            <p className="text-[17px] leading-relaxed dark:text-gray-300 text-gray-700">It may have been changed. Ask the classmate who sent it for the new one.</p>
          </>
        ) : (
          <>
            <p className="text-[15px] dark:text-gray-300 text-gray-700 mt-8">You are invited to share lecture notes with</p>
            <h1 className="text-[30px] sm:text-[36px] font-bold tracking-tight leading-[1.15] mt-1 mb-3 break-words">{g.name}</h1>
            <p className="text-[15px] dark:text-gray-300 text-gray-700">{people} {people === 1 ? 'person is' : 'people are'} in this group.</p>
            {headings.length > 0 && (
              <div className="mt-6 rounded-2xl border dark:border-white/[0.08] border-black/[0.08] dark:bg-white/[0.03] bg-white px-5 py-5">
                <h2 className="text-[15px] font-semibold mb-2">In the latest notes: {latest!.title}</h2>
                <ul className="list-disc pl-5 space-y-1 marker:text-brand-500/60">{headings.map(h => <li key={h} className="text-[15px] dark:text-white/80 text-gray-800">{h}</li>)}</ul>
              </div>
            )}
            <JoinGroup code={code} refCode={refCode} />
            <ReportLink inviteCode={code} what="this group" />
          </>
        )}
      </div>
    </main>
  )
}
