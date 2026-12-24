'use client'

// "Add to a group" on a lecture's notes: pick the group, see exactly what will
// be shared, hide anything, add. Nothing leaves the lecture before the button.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import type { NotesSection } from '@/lib/lectureNotes'
import { groupAction, groupError, groupRead, type GroupCard } from '@/lib/groups'
import { day, input, label, primary, quiet, Sheet, Waiting } from '@/components/GroupUi'

/** What sharing means, read and ticked once per group before the first notes. */
export function ShareRules({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="rounded-2xl border dark:border-brand-500/25 border-brand-200 dark:bg-brand-500/[0.07] bg-brand-50 px-4 py-4 text-[14px] leading-relaxed">
      <p className="font-semibold mb-1.5">Before you share for the first time</p>
      <ul className="list-disc pl-5 space-y-1 dark:text-white/80 text-gray-800">
        <li>Everyone in this group can read these notes, including people who join later.</li>
        <li>Your transcript and recording are never shared.</li>
        <li>The notes leave your computer. To combine them with other people&rsquo;s, our server sends them to OpenAI, without your name.</li>
        <li>You can take them back at any time.</li>
      </ul>
      <label className="flex items-start gap-3 mt-3 cursor-pointer">
        <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} className="mt-1 h-4 w-4 accent-[#5B3F8F]" />
        <span>I understand, and my university or lecturer allows me to share notes with classmates.</span>
      </label>
    </div>
  )
}

interface Preview {
  version: string
  agreed: boolean; sections: NotesSection[]; reminders: string[]; words: number; title: string
  suggested: string | null; already: boolean; lectures: { id: string; title: string; heldAt: string }[]
}

export function AddToGroup({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const [groups, setGroups] = useState<GroupCard[] | null>(null)
  const [group, setGroup] = useState<GroupCard | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [lectureId, setLectureId] = useState('')
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [added, setAdded] = useState<string | null>(null)

  const choose = async (g: GroupCard) => {
    setGroup(g); setPreview(null); setError('')
    const { data, error: e } = await groupAction<Preview>('preview', { groupId: g.id, sessionId })
    if (!data) { setError(groupError(e ?? '')); return }
    setPreview(data); setLectureId(data.suggested ?? ''); setAgree(data.agreed)
  }
  useEffect(() => {
    let gone = false
    void groupRead<{ groups: GroupCard[] }>('').then(({ data, error: e }) => {
      if (gone) return
      if (!data) { setError(groupError(e ?? '')); return }
      setGroups(data.groups)
      if (data.groups.length === 1) void choose(data.groups[0])
    })
    return () => { gone = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId])

  const flip = (k: string) => setHidden(h => { const n = new Set(h); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const add = async () => {
    if (!group || busy) return
    setBusy(true); setError('')
    const { data, error: e } = await groupAction<{ id: string }>('contribute', { groupId: group.id, sessionId, lectureId: lectureId || null, hide: [...hidden], version: preview?.version, agree })
    setBusy(false)
    if (data) setAdded(data.id); else setError(groupError(e ?? ''))
  }

  const row = (k: string, text: string) => (
    <li key={k}>
      <label className="flex items-start gap-3 py-1 cursor-pointer">
        <input type="checkbox" checked={!hidden.has(k)} onChange={() => flip(k)} className="mt-1 h-4 w-4 shrink-0 accent-[#5B3F8F]" />
        <span className={`text-[14px] leading-relaxed ${hidden.has(k) ? 'line-through dark:text-white/45 text-gray-500' : 'dark:text-white/85 text-gray-800'}`}>{text}</span>
      </label>
    </li>
  )

  return (
    <Sheet title={added ? 'Added' : group ? `Add to ${group.name}` : 'Add to a group'} onClose={onClose}>
      {added && group ? (
        <>
          <p className="text-[15px] leading-relaxed mb-5">Your group can read these notes now. You can take them back from the lecture&rsquo;s page at any time.</p>
          <Link href={`/groups/${group.id}/${added}`} className={`${primary} inline-block`}>See the class notes</Link>
        </>
      ) : (
        <>
          {error && <p role="alert" className="text-[14px] text-red-700 dark:text-red-300 mb-4">{error}</p>}
          {!groups && !error && <Waiting />}
          {groups?.length === 0 && (
            <>
              <p className="text-[15px] leading-relaxed mb-5">You are not in a group yet. Start one for this module, then come back to add these notes.</p>
              <Link href="/groups" className={`${primary} inline-block`}>Go to Groups</Link>
            </>
          )}
          {!group && !!groups?.length && (
            <div className="flex flex-col gap-2">
              {groups.map(g => <button key={g.id} onClick={() => choose(g)} className={`${quiet} text-left`}>{g.name}</button>)}
            </div>
          )}
          {group && !preview && !error && <Waiting />}
          {group && preview && (
            <div className="space-y-5">
              <label className="block">
                <span className={`${label} block mb-1.5`}>Which lecture is this?</span>
                <select value={lectureId} onChange={e => setLectureId(e.target.value)} className={input}>
                  <option value="">A new one: {preview.title}</option>
                  {preview.lectures.map(l => <option key={l.id} value={l.id}>{l.title}, {day(l.heldAt)}</option>)}
                </select>
                {preview.suggested && lectureId === preview.suggested && (
                  <span className="block text-[13px] dark:text-white/65 text-gray-600 mt-1.5">
                    {preview.already ? 'You have already added this lecture. Adding again replaces it.' : 'This looks like the same lecture as yours, so your notes will be combined.'}
                  </span>
                )}
              </label>
              <div>
                <p className={`${label} mb-2`}>What your group will see</p>
                <p className="text-[13px] dark:text-white/65 text-gray-600 mb-2">Untick anything you want to leave out.{preview.words ? ` ${preview.words === 1 ? 'The word explained in this lecture is' : `The ${preview.words} words explained in this lecture are`} added too.` : ''}</p>
                <div className="max-h-[34dvh] overflow-y-auto rounded-2xl border dark:border-white/[0.08] border-black/[0.1] dark:bg-white/[0.03] bg-white px-4 py-3" tabIndex={0} aria-label="Notes to share">
                  {preview.sections.map((s, i) => (
                    <div key={i} className="mb-3 last:mb-0">
                      {s.heading && <p className="text-[14px] font-semibold mb-0.5">{s.heading}</p>}
                      <ul>{s.points.map((p, j) => row(`${i}.${j}`, p))}</ul>
                    </div>
                  ))}
                  {preview.reminders.length > 0 && <div><p className="text-[14px] font-semibold mb-0.5">Dates and reminders</p><ul>{preview.reminders.map((r, i) => row(`r.${i}`, r))}</ul></div>}
                </div>
              </div>
              {!preview.agreed && <ShareRules checked={agree} onChange={setAgree} />}
              <button onClick={add} disabled={busy || !agree} className={`${primary} w-full`}>{busy ? 'Adding…' : 'Add to the group'}</button>
            </div>
          )}
        </>
      )}
    </Sheet>
  )
}
