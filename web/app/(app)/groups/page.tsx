'use client'

// Every study group you are in, one card per module.
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { capture } from '@/lib/analytics'
import { groupAction, groupError, groupRead, GROUP_NAME_MAX, SHOWN_NAME_MAX, type GroupCard } from '@/lib/groups'
import { AskAge } from '@/components/AskAge'
import { card, input, label, primary, Problem, Sheet, Waiting } from '@/components/GroupUi'

export default function GroupsPage() {
  const router = useRouter()
  const [groups, setGroups] = useState<GroupCard[] | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [shown, setShown] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')

  const load = useCallback(async () => {
    const { data, error: e } = await groupRead<{ groups: GroupCard[] }>('')
    if (data) { setGroups(data.groups); setError('') } else setError(e ?? 'failed')
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); capture('groups_viewed', {}) }, [load])

  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy || !name.trim()) return
    setBusy(true); setFormError('')
    const { data, error: err } = await groupAction<{ id: string }>('create', { name, shownName: shown })
    if (data) router.push(`/groups/${data.id}?invite=1`)
    else { setFormError(groupError(err ?? '')); setBusy(false) }
  }

  return (
    <main className="ph-no-capture min-h-dvh dark:bg-[#110B1C] bg-[#F3F0F8] dark:text-white text-gray-900 nav-bottom-pad">
      <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 py-8">
        <div className="flex flex-col sm:flex-row items-start justify-between gap-4 mb-6 pr-[108px] sm:pr-0">
          <div>
            <h1 className="text-[30px] font-bold tracking-tight leading-tight">Groups</h1>
            <p className="text-[14px] dark:text-white/65 text-gray-600 mt-1">Share lecture notes with people on your course.</p>
          </div>
          {!!groups?.length && <button onClick={() => setOpen(true)} className={`${primary} shrink-0`}>Start a group</button>}
        </div>

        {error === 'not_open' ? <Problem>Groups are not open yet. We are still trying them out.</Problem>
          : error === 'age_unknown' ? <div className={`${card} px-6 py-7 max-w-[440px]`}><AskAge onDone={load} /></div>
          : ['too_young', 'blocked'].includes(error) ? <Problem>{groupError(error)}</Problem>
          : error ? <Problem retry={load}>{groupError(error)}</Problem>
          : !groups ? <Waiting />
          : groups.length === 0 ? (
            <div className={`${card} px-6 py-10 text-center`}>
              <p className="text-[18px] font-semibold mb-2">Missed a lecture? Your group has it.</p>
              <p className="text-[15px] leading-relaxed dark:text-white/70 text-gray-700 max-w-[440px] mx-auto mb-6">
                Start a group for a module and send the link to your course chat. When someone adds their notes, everyone
                in the group can read them. It works even if you are the only one using Demist.
              </p>
              <button onClick={() => setOpen(true)} className={primary}>Start a group</button>
            </div>
          ) : (
            <ul className="space-y-3">
              {groups.map(g => (
                <li key={g.id}>
                  <Link href={`/groups/${g.id}`} className={`${card} block px-5 py-4 dark:hover:bg-white/[0.05] hover:bg-[#FBFAFD] transition-colors`}>
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-[16px] font-semibold min-w-0 truncate">{g.name}</p>
                      {g.fresh > 0 && <span className="shrink-0 text-[12px] font-semibold px-2.5 py-1 rounded-full dark:bg-brand-500/20 bg-brand-100 dark:text-brand-200 text-brand-800">{g.fresh} new</span>}
                    </div>
                    <p className="text-[13px] dark:text-white/60 text-gray-600 mt-1">
                      {g.members} {g.members === 1 ? 'person' : 'people'} · {g.lectures} lecture{g.lectures === 1 ? '' : 's'}{g.latest ? ` · latest: ${g.latest}` : ''}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
      </div>

      {open && (
        <Sheet title="Start a group" onClose={() => setOpen(false)}>
          <form onSubmit={create} className="space-y-4">
            <label className="block">
              <span className={`${label} block mb-1.5`}>Module name</span>
              <input autoFocus value={name} onChange={e => setName(e.target.value)} maxLength={GROUP_NAME_MAX} placeholder="Cognitive Psychology" className={input} />
            </label>
            <label className="block">
              <span className={`${label} block mb-1.5`}>Your name in this group (optional)</span>
              <input value={shown} onChange={e => setShown(e.target.value)} maxLength={SHOWN_NAME_MAX} placeholder="A classmate" className={input} />
              <span className="block text-[13px] dark:text-white/60 text-gray-600 mt-1.5">Leave it empty and you show up as &ldquo;A classmate&rdquo;.</span>
            </label>
            {formError && <p role="alert" className="text-[14px] text-red-700 dark:text-red-300">{formError}</p>}
            <button type="submit" disabled={busy || !name.trim()} className={`${primary} w-full`}>{busy ? 'Starting…' : 'Start the group'}</button>
          </form>
        </Sheet>
      )}
    </main>
  )
}
