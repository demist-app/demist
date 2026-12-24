'use client'

// One group: its lectures, the invite link, and the people in it.
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { capture } from '@/lib/analytics'
import { groupAction, groupError, groupRead, inviteUrl, SHOWN_NAME_MAX, TYPED_MAX, type GroupView, type LectureAsk } from '@/lib/groups'
import { ShareRules } from '@/components/AddToGroup'
import { AskForLecture, LectureAsks } from '@/components/GroupAsks'
import { Report } from '@/components/GroupReport'
import { card, day, input, label, link, primary, Problem, quiet, Sheet, Waiting } from '@/components/GroupUi'

export default function GroupPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const [g, setG] = useState<GroupView | null>(null)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [open, setOpen] = useState<'people' | 'type' | 'leave' | 'report' | 'ask' | null>(null)
  const [answering, setAnswering] = useState<LectureAsk | null>(null)

  const load = useCallback(async () => {
    const { data, error: e } = await groupRead<GroupView>(`group=${encodeURIComponent(id)}`)
    if (data) { setG(data); setError('') } else setError(e ?? 'failed')
  }, [id])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load() }, [load])

  const say = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 4000) }
  const act = async (action: string, body: Record<string, unknown>, then: string) => {
    const { error: e } = await groupAction(action, { groupId: id, ...body })
    if (e) { say(groupError(e)); return false }
    await load(); say(then); return true
  }

  const invite = async () => {
    if (!g) return
    const url = inviteUrl(g.inviteCode, g.refCode)
    const text = `Join our ${g.name} group on Demist. We share lecture notes there, so nobody misses out: `
    capture('group_invite_copied', { members: g.members.length })
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> }
    if (nav.share && window.matchMedia('(pointer: coarse)').matches) {
      try { await nav.share({ text, url }) } catch { /* closed the sheet */ }
      return
    }
    try { await navigator.clipboard.writeText(text + url); say('Invite copied. Paste it in your course chat.') } catch { say(url) }
  }

  return (
    <main className="ph-no-capture min-h-dvh dark:bg-[#110B1C] bg-[#F3F0F8] dark:text-white text-gray-900 nav-bottom-pad">
      <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 py-6">
        <Link href="/groups" className={link}>← Groups</Link>
        {error ? <Problem retry={['not_found', 'removed', 'blocked', 'too_young', 'age_unknown'].includes(error) ? undefined : load}>{groupError(error)}</Problem> : !g ? <div className="mt-6"><Waiting /></div> : (
          <>
            <h1 className="text-[28px] font-bold tracking-tight leading-tight mt-3 break-words">{g.name}</h1>
            <button onClick={() => setOpen('people')} className={`${link} -ml-1 mt-1`}>{g.members.length} {g.members.length === 1 ? 'person' : 'people'} · manage</button>
            <div className="flex flex-wrap gap-2 mt-4">
              <button onClick={invite} className={primary}>Invite classmates</button>
              <button onClick={() => { setAnswering(null); setOpen('type') }} className={quiet}>Type or paste notes</button>
              {g.asks && g.members.length > 1 && <button onClick={() => setOpen('ask')} className={quiet}>Ask for a lecture</button>}
            </div>
            <p aria-live="polite" className="min-h-[20px] mt-3 text-[14px] dark:text-brand-200 text-brand-800 break-words">{msg}</p>

            <LectureAsks g={g} act={act} reload={() => void load()} onType={a => { setAnswering(a); setOpen('type') }} />

            <h2 className={`${label} mt-5 mb-3`}>Lectures</h2>
            {g.lectures.length === 0 ? (
              <div className={`${card} px-6 py-8`}>
                <p className="text-[16px] font-semibold mb-1.5">No notes here yet</p>
                <p className="text-[15px] leading-relaxed dark:text-white/70 text-gray-700">
                  After a lecture, open its notes in <Link href="/history" className="underline underline-offset-2">History</Link> and press
                  &ldquo;Add to a group&rdquo;. If you missed one, send the invite to someone who went.
                </p>
              </div>
            ) : (
              <ul className="space-y-2.5">
                {g.lectures.map(l => (
                  <li key={l.id}>
                    <Link href={`/groups/${g.id}/${l.id}`} className={`${card} flex items-center justify-between gap-4 px-5 py-4 dark:hover:bg-white/[0.05] hover:bg-[#FBFAFD] transition-colors`}>
                      <span className="min-w-0">
                        <span className="block text-[15px] font-semibold truncate">{l.title}</span>
                        <span className="block text-[13px] dark:text-white/60 text-gray-600 mt-0.5">
                          {day(l.heldAt)} · {l.people === 1 ? 'notes from 1 person' : `notes from ${l.people} people`}{l.mine ? ', including you' : ''}
                        </span>
                      </span>
                      <span className="shrink-0 text-[12px] font-semibold dark:text-brand-300 text-brand-700">{l.locked ? 'Pro' : l.fresh ? 'New' : ''}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {g.historyDays !== null && g.lectures.some(l => l.locked) && (
              <p className="text-[13px] dark:text-white/60 text-gray-600 mt-3">Free shows the last {g.historyDays} days of class notes. Pro keeps the whole term.</p>
            )}
            <div className="mt-10 flex gap-4">
              <button onClick={() => setOpen('report')} className={link}>Report a problem</button>
              <button onClick={() => setOpen('leave')} className={link}>Leave group</button>
            </div>

            {open === 'people' && <People g={g} act={act} onClose={() => setOpen(null)} />}
            {open === 'ask' && <AskForLecture g={g} onClose={() => setOpen(null)} onAsked={() => { setOpen(null); void load(); say('Asked. Your group will see it here.') }} />}
            {open === 'type' && <TypeNotes g={g} ask={answering} onClose={() => setOpen(null)} onAdded={lid => router.push(`/groups/${g.id}/${lid}`)} />}
            {open === 'report' && <Report groupId={g.id} onClose={() => setOpen(null)} />}
            {open === 'leave' && (
              <Sheet title={`Leave ${g.name}?`} onClose={() => setOpen(null)}>
                <p className="text-[15px] leading-relaxed dark:text-white/75 text-gray-700 mb-5">
                  You will not be able to read the group&rsquo;s notes any more. What should happen to the notes you added?
                  {g.members.length === 1 ? ' You are the only person here, so the group will be deleted.' : ''}
                </p>
                <div className="flex flex-col gap-2">
                  {[false, true].map(keep => (keep && g.members.length === 1) ? null : (
                    <button key={String(keep)} className={quiet} onClick={async () => {
                      const { error: e } = await groupAction('leave', { groupId: g.id, keepNotes: keep })
                      if (e) { setOpen(null); say(groupError(e)) } else router.replace('/groups')
                    }}>{g.members.length === 1 ? 'Leave and delete the group' : keep ? 'Leave, and let the group keep them' : 'Leave, and take my notes with me'}</button>
                  ))}
                </div>
              </Sheet>
            )}
          </>
        )}
      </div>
    </main>
  )
}

function People({ g, act, onClose }: { g: GroupView; act: (a: string, b: Record<string, unknown>, t: string) => Promise<boolean>; onClose: () => void }) {
  const [name, setName] = useState(g.shownName ?? '')
  const [groupName, setGroupName] = useState(g.name)
  const [sure, setSure] = useState<string | null>(null)
  return (
    <Sheet title="People" onClose={onClose}>
      <ul className="space-y-1 mb-6">
        {g.members.map(m => (
          <li key={m.id} className="flex items-center justify-between gap-3 py-1.5">
            <span className="text-[15px] min-w-0 truncate">{m.name ?? 'A classmate'}{m.me ? ' (you)' : ''}{m.owner ? <span className="dark:text-white/55 text-gray-600"> · runs the group</span> : ''}</span>
            {g.owner && !m.me && (sure === m.id
              ? <button className="text-[13px] font-semibold text-red-700 dark:text-red-300 px-1 py-1" onClick={async () => { await act('remove', { memberId: m.id }, 'Removed, and the invite link was changed.'); setSure(null) }}>Remove them and their notes</button>
              : <button className={link} onClick={() => setSure(m.id)}>Remove</button>)}
          </li>
        ))}
      </ul>
      <form className="mb-5" onSubmit={async e => { e.preventDefault(); if (await act('set_name', { shownName: name }, 'Name saved.')) onClose() }}>
        <label className="block"><span className={`${label} block mb-1.5`}>Your name here</span>
          <span className="flex gap-2"><input value={name} onChange={e => setName(e.target.value)} maxLength={SHOWN_NAME_MAX} placeholder="A classmate" className={input} /><button className={quiet}>Save</button></span></label>
      </form>
      {g.owner && (
        <>
          <form className="mb-5" onSubmit={async e => { e.preventDefault(); if (await act('rename', { name: groupName }, 'Group renamed.')) onClose() }}>
            <label className="block"><span className={`${label} block mb-1.5`}>Group name</span>
              <span className="flex gap-2"><input value={groupName} onChange={e => setGroupName(e.target.value)} maxLength={80} className={input} /><button className={quiet} disabled={!groupName.trim()}>Save</button></span></label>
          </form>
          <button className={link} onClick={async () => { if (await act('reset_link', {}, 'The old invite link no longer works.')) onClose() }}>Change the invite link</button>
        </>
      )}
    </Sheet>
  )
}

function TypeNotes({ g, ask, onClose, onAdded }: { g: GroupView; ask: LectureAsk | null; onClose: () => void; onAdded: (lectureId: string) => void }) {
  const [text, setText] = useState('')
  const [title, setTitle] = useState(ask?.title ?? '')
  const [date, setDate] = useState(() => ask?.heldOn ?? new Date().toLocaleDateString('en-CA'))
  const [lectureId, setLectureId] = useState('')
  const [agree, setAgree] = useState(g.agreed)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    const { data, error: err } = await groupAction<{ id: string }>('type', { groupId: g.id, text, title, date, lectureId: lectureId || null, requestId: ask?.id ?? null, agree })
    if (data) onAdded(data.id); else { setError(groupError(err ?? '')); setBusy(false) }
  }
  return (
    <Sheet title="Type or paste notes" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <label className="block"><span className={`${label} block mb-1.5`}>Which lecture</span>
          <select value={lectureId} onChange={e => setLectureId(e.target.value)} className={input}>
            <option value="">A lecture that is not here yet</option>
            {g.lectures.map(l => <option key={l.id} value={l.id}>{l.title}, {day(l.heldAt)}</option>)}
          </select></label>
        {!lectureId && (
          <div className="grid sm:grid-cols-[1fr_auto] gap-3">
            <label className="block"><span className={`${label} block mb-1.5`}>Lecture name</span><input value={title} onChange={e => setTitle(e.target.value)} maxLength={200} placeholder="Week 4: memory" className={input} /></label>
            <label className="block"><span className={`${label} block mb-1.5`}>Date</span><input type="date" value={date} onChange={e => setDate(e.target.value)} className={input} /></label>
          </div>
        )}
        {g.lectures.find(l => l.id === lectureId)?.mine && <p className="text-[13px] dark:text-white/65 text-gray-600">You have already added notes to this lecture. These will replace them.</p>}
        <label className="block"><span className={`${label} block mb-1.5`}>Your notes</span>
          <textarea value={text} onChange={e => setText(e.target.value)} maxLength={TYPED_MAX} rows={9} placeholder={'One idea per line works best'} className={input} /></label>
        {!g.agreed && <ShareRules checked={agree} onChange={setAgree} />}
        {error && <p role="alert" className="text-[14px] text-red-700 dark:text-red-300">{error}</p>}
        <button type="submit" disabled={busy || text.trim().length < 3 || !agree || (!lectureId && !title.trim())} className={`${primary} w-full`}>{busy ? 'Adding…' : 'Add to the group'}</button>
      </form>
    </Sheet>
  )
}
