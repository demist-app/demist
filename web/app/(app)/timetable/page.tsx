'use client'

// A student's classes, from the calendar file their university gives or added
// by hand. The file is read on this computer. People's calendars hold private
// things too, so nothing is saved until they tick it, and what they leave
// unticked never leaves the computer.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { capture } from '@/lib/analytics'
import { useFeature } from '@/lib/useFeature'
import { endOf, type ClassEntry } from '@/lib/classNow'
import { byHand, clock, groupClasses, MAX_ENTRIES, MAX_FILE_BYTES, readCalendar, toSave, type ClassGroup, type NewEntry } from '@/lib/timetable'
import { localDate } from '@/lib/deadlines'
import { loadClasses, removeClasses, saveClasses } from '@/lib/studyPlan'
import { card, day, input, label, link, primary, Problem, quiet, Sheet, Waiting } from '@/components/GroupUi'

const DAY = 86_400_000
const muted = 'text-[14px] leading-relaxed dark:text-white/65 text-gray-600'
const field = 'text-[13px] font-medium dark:text-white/80 text-gray-800 block mb-1'
const NOT_SAVED = 'That was not saved. Check your connection and try again.'

const WHY: Record<string, string> = {
  too_big: 'That file is too big to read here. Files up to 5 MB work.',
  zip: 'That is a zip file. Open it first, then choose the file inside that ends in .ics.',
  not_calendar: 'That does not look like a calendar file. Look for one that ends in .ics.',
  empty: 'That calendar file has nothing in it.',
  unreadable: 'That file could not be opened. Try downloading it again.',
}

interface Found { groups: ClassGroup[]; notes: string[] }
type Undo = { text: string; back: (() => Promise<boolean>) | null }

const monday = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d }

export default function TimetablePage() {
  const on = useFeature('timetable')
  const [waited, setWaited] = useState(false)
  // The switch reads as off until it is known.
  useEffect(() => { const id = setTimeout(() => setWaited(true), 4000); return () => clearTimeout(id) }, [])
  return (
    <main className="min-h-dvh dark:bg-[#110B1C] bg-[#F3F0F8] dark:text-white text-gray-900 nav-bottom-pad">
      <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 py-8">
        <h1 className="text-[30px] font-bold tracking-tight leading-tight pr-16 sm:pr-0">Timetable</h1>
        {on ? <Timetable /> : waited ? <Problem>The timetable is not open yet. We are still trying it out.</Problem> : <div className="mt-6"><Waiting /></div>}
      </div>
    </main>
  )
}

function Timetable() {
  const [classes, setClasses] = useState<ClassEntry[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [week, setWeek] = useState(() => monday(Date.now()).getTime())
  const [problem, setProblem] = useState('')
  const [reading, setReading] = useState(false)
  const [found, setFound] = useState<Found | null>(null)
  const [adding, setAdding] = useState(false)
  const [picked, setPicked] = useState<ClassEntry | null>(null)
  const [clearing, setClearing] = useState(false)
  const [undo, setUndo] = useState<Undo | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    const list = await loadClasses()
    setFailed(!list)
    if (list) setClasses(list)
    return list
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); capture('timetable_viewed', {}) }, [load])

  const days = useMemo(() => {
    const end = new Date(week); end.setDate(end.getDate() + 7)
    const by = new Map<string, ClassEntry[]>()
    for (const c of classes ?? []) {
      const t = Date.parse(c.starts_at)
      if (t >= week && t < end.getTime()) { const k = localDate(new Date(t)); by.set(k, [...(by.get(k) ?? []), c]) }
    }
    return [...by]
  }, [classes, week])
  const move = (weeks: number) => { const d = new Date(week); d.setDate(d.getDate() + weeks * 7); setWeek(monday(d.getTime()).getTime()) }
  const thisWeek = monday(Date.now()).getTime()

  const choose = async (file: File | undefined) => {
    if (!file) return
    setProblem(''); setReading(true)
    // Lets "Reading" appear: a large file holds the page for a moment.
    await new Promise(r => setTimeout(r, 30))
    try {
      const r = file.size > MAX_FILE_BYTES ? { ok: false as const, why: 'too_big' as const } : readCalendar(await file.text())
      if (!r.ok) { setProblem(WHY[r.why]); capture('timetable_file_refused', { why: r.why }); return }
      capture('timetable_file_read', { entries: r.entries.length, timetable_file: r.timetableFile, all_day: r.allDay, cancelled: r.cancelled, once_only: r.onceOnly, unreadable: r.unreadable })
      if (!r.entries.length) { setProblem('There is nothing in that file for the next 6 months. If your new timetable is out, download the file again.'); return }
      setFound({
        groups: groupClasses(r.entries, r.timetableFile),
        notes: [
          r.allDay ? `${r.allDay} all-day ${r.allDay === 1 ? 'event was' : 'events were'} left out.` : '',
          r.onceOnly ? `${r.onceOnly} ${r.onceOnly === 1 ? 'event repeats' : 'events repeat'} in a way Demist cannot follow, so only the first date is here.` : '',
          r.unreadable ? `${r.unreadable} ${r.unreadable === 1 ? 'event' : 'events'} could not be read.` : '',
        ].filter(Boolean),
      })
    } catch { setProblem(WHY.unreadable); capture('timetable_file_refused', { why: 'threw' }) } finally {
      setReading(false)
      if (fileRef.current) fileRef.current.value = ''   // so the same file can be chosen again
    }
  }

  const save = async (entries: NewEntry[], opts?: Parameters<typeof saveClasses>[1]): Promise<boolean> => {
    const ok = await saveClasses(entries, opts)
    await load()
    return ok
  }
  const remove = async (list: ClassEntry[], text: string) => {
    const ok = await removeClasses(list.map(c => c.id))
    await load()
    setPicked(null); setClearing(false)
    if (ok) capture('timetable_removed', { entries: list.length })
    setUndo(ok ? { text, back: () => save(list.map(({ id: _id, ...c }) => c)) } : { text: NOT_SAVED, back: null })
  }

  if (failed && !classes) return <Problem retry={() => void load()}>Your timetable could not be loaded.</Problem>
  if (!classes) return <div className="mt-6"><Waiting /></div>
  const ahead = classes.filter(c => endOf(c) > Date.now())

  return (
    <>
      <p className={`${muted} mt-1`}>Demist shows your next class on Home and names each lecture when you record it.</p>
      <div className="flex flex-wrap gap-2 mt-5">
        <button className={ahead.length ? quiet : primary} disabled={reading} onClick={() => fileRef.current?.click()}>{reading ? 'Reading your file' : 'Import a calendar file'}</button>
        <button className={quiet} onClick={() => setAdding(true)}>Add a class</button>
        <input ref={fileRef} type="file" accept=".ics,.ical,.ifb,text/calendar" className="hidden" aria-label="Calendar file" onChange={e => void choose(e.target.files?.[0])} />
      </div>
      <p role="alert" className={problem ? 'mt-3 text-[14px]' : 'sr-only'}>{problem}</p>
      <details className="mt-2">
        <summary className={`${link} cursor-pointer`}>Where to find the file</summary>
        <div className={`${muted} mt-1 space-y-1.5`}>
          <p>In your university timetable, look for Export, Download or iCal. It gives you a file ending in .ics.</p>
          <p>If you only get a link, paste it into your browser and it usually downloads the file.</p>
          <p>Google Calendar gives a zip file: Settings, then Import and export, then Export. Open the zip and choose the .ics file inside.</p>
          <p>The file is read on this computer. Only the classes you tick are saved.</p>
        </div>
      </details>
      <p aria-live="polite" className={undo ? 'mt-4 text-[14px]' : 'sr-only'}>
        {undo?.text}{undo?.back && <> <button className={`${link} min-h-10`} onClick={() => void undo.back!().then(ok => setUndo(ok ? null : { text: NOT_SAVED, back: undo.back }))}>Undo</button></>}
      </p>

      {classes.length > 0 && (
        <>
          <div className="flex items-center justify-between gap-2 mt-6 mb-3">
            <button onClick={() => move(-1)} disabled={week <= thisWeek} className={`${link} min-h-10 disabled:opacity-40`}>Earlier</button>
            <h2 className="text-[15px] font-semibold text-center">{week === thisWeek ? 'This week' : `Week of ${day(new Date(week).toISOString())}`}</h2>
            <button onClick={() => move(1)} disabled={week + 7 * DAY > Date.parse(classes[classes.length - 1].starts_at)} className={`${link} min-h-10 disabled:opacity-40`}>Later</button>
          </div>
          {days.length === 0 && <p className={`${muted} py-6 text-center`}>No classes this week.</p>}
          <div className="space-y-5">
            {days.map(([k, list]) => (
              <section key={k}>
                <h3 className={`${label} mb-2`}>{day(list[0].starts_at)}</h3>
                <ul className={`${card} divide-y dark:divide-white/[0.05] divide-black/[0.06]`}>
                  {list.map(c => (
                    <li key={c.id}>
                      <button onClick={() => setPicked(c)} className="w-full text-left px-4 py-3 flex gap-4 items-baseline rounded-2xl dark:hover:bg-white/[0.03] hover:bg-black/[0.02]">
                        <span className="shrink-0 w-12 text-[14px] tabular-nums dark:text-white/75 text-gray-700">{clock(c.starts_at)}</span>
                        <span className="min-w-0">
                          <span className="block text-[15px] font-medium break-words">{c.title}</span>
                          {c.location && <span className={`block ${muted} break-words`}>{c.location}</span>}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          <button onClick={() => setClearing(true)} className={`${link} min-h-10 mt-6`}>Remove the whole timetable</button>
        </>
      )}

      {found && <Preview found={found} existing={classes} onClose={() => setFound(null)} onSave={(e, progress) => save(e, { replacing: classes, progress })} onDone={n => { setFound(null); setUndo({ text: `${n} ${n === 1 ? 'class' : 'classes'} saved.`, back: null }) }} />}
      {adding && <AddClass room={MAX_ENTRIES - classes.length} onClose={() => setAdding(false)} onSave={save} />}
      {picked && (
        <Sheet title={picked.title} onClose={() => setPicked(null)}>
          <p className={muted}>{day(picked.starts_at)}, {clock(picked.starts_at)}{picked.ends_at ? ` to ${clock(picked.ends_at)}` : ''}{picked.location ? `, ${picked.location}` : ''}</p>
          <div className="flex flex-wrap gap-2 mt-5">
            <button className={quiet} onClick={() => void remove([picked], `Removed ${picked.title} on ${day(picked.starts_at)}.`)}>Remove this one</button>
            {classes.filter(c => c.title === picked.title).length > 1 && (
              <button className={quiet} onClick={() => { const all = classes.filter(c => c.title === picked.title); void remove(all, `Removed ${all.length} classes called ${picked.title}.`) }}>Remove every {picked.title}</button>
            )}
          </div>
        </Sheet>
      )}
      {clearing && (
        <Sheet title="Remove the whole timetable?" onClose={() => setClearing(false)}>
          <p className={muted}>This takes away {classes.length} {classes.length === 1 ? 'class' : 'classes'}. Your lectures and notes stay as they are.</p>
          <div className="flex flex-wrap gap-2 mt-5">
            <button className={quiet} onClick={() => void remove(classes, 'Your timetable has been removed.')}>Remove it</button>
            <button className={`${link} px-3 min-h-10`} onClick={() => setClearing(false)}>Keep it</button>
          </div>
        </Sheet>
      )}
    </>
  )
}

function Preview({ found, existing, onClose, onSave, onDone }: {
  found: Found; existing: ClassEntry[]; onClose: () => void; onSave: (e: NewEntry[], progress: (n: number) => void) => Promise<boolean>; onDone: (n: number) => void
}) {
  const [ticked, setTicked] = useState(() => new Set(found.groups.filter(g => g.looksLikeClass).map(g => g.key)))
  const [done, setDone] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const flip = (k: string) => setTicked(prev => { const n = new Set(prev); if (!n.delete(k)) n.add(k); return n })
  // Classes already saved from this same calendar are replaced, so they take no extra room.
  const { entries, left } = useMemo(() => {
    const uids = new Set(found.groups.filter(g => ticked.has(g.key)).flatMap(g => g.entries.map(e => e.uid)))
    return toSave(found.groups, ticked, MAX_ENTRIES - existing.filter(c => !uids.has(c.uid)).length)
  }, [found, ticked, existing])
  const save = async () => {
    setFailed(false); setDone(0)
    const ok = await onSave(entries, setDone)
    setDone(null)
    if (!ok) { setFailed(true); return }
    capture('timetable_imported', { classes: ticked.size, entries: entries.length, offered: found.groups.length })
    onDone(ticked.size)
  }
  return (
    <Sheet title="Which of these are your classes?" onClose={onClose}>
      <p className={`${muted} -mt-1 mb-4`}>Only what you tick is saved. Everything else in the file stays on this computer.</p>
      <ul className={`${card} divide-y dark:divide-white/[0.05] divide-black/[0.06]`}>
        {found.groups.map(g => (
          <li key={g.key}>
            <label className="flex items-start gap-3 px-4 py-3 cursor-pointer">
              <input type="checkbox" checked={ticked.has(g.key)} onChange={() => flip(g.key)} className="mt-1 w-5 h-5 shrink-0 accent-brand-600" />
              <span className="min-w-0">
                <span className="block text-[15px] font-medium break-words">{g.title}</span>
                <span className="block text-[13px] dark:text-white/65 text-gray-600">{g.when}{g.count > 1 ? `, ${g.count} times` : ''}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {[...found.notes, left ? `Demist keeps ${MAX_ENTRIES} classes, so the last ${left} are left out.` : ''].filter(Boolean).map(n => <p key={n} className={`${muted} mt-2`}>{n}</p>)}
      <p role="alert" className={failed ? 'mt-3 text-[14px]' : 'sr-only'}>{failed ? 'Not everything was saved. Check your connection and press the button again: nothing will be added twice.' : ''}</p>
      <div className="sticky bottom-0 -mx-5 sm:-mx-7 -mb-6 px-5 sm:px-7 py-4 mt-4 dark:bg-[#1B1329] bg-[#F8F6FB] border-t dark:border-white/[0.07] border-black/[0.08]">
        <button className={primary} disabled={!entries.length || done !== null} onClick={() => void save()} aria-live="polite">
          {done !== null ? `Saving ${done} of ${entries.length}` : ticked.size ? `Save ${ticked.size} ${ticked.size === 1 ? 'class' : 'classes'}` : 'Tick your classes'}
        </button>
      </div>
    </Sheet>
  )
}

function AddClass({ room, onClose, onSave }: { room: number; onClose: () => void; onSave: (e: NewEntry[]) => Promise<boolean> }) {
  const [title, setTitle] = useState('')
  const [where, setWhere] = useState('')
  const [date, setDate] = useState(() => localDate(new Date()))
  const [start, setStart] = useState('10:00')
  const [end, setEnd] = useState('11:00')
  const [weekly, setWeekly] = useState(true)
  const [until, setUntil] = useState(() => localDate(new Date(Date.now() + 77 * DAY)))
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [uid] = useState(() => `hand-${crypto.randomUUID()}`)   // pressing Add twice saves one class
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (end <= start) { setProblem('The end time has to be after the start time.'); return }
    if (weekly && until < date) { setProblem('The last date has to be after the first one.'); return }
    const entries = byHand({ title, room: where, date, start, end, until: weekly ? until : null }, uid)
    if (!entries.length) { setProblem('Add a name, a day and both times.'); return }
    if (entries.length > room) { setProblem(`Your timetable is full. Demist keeps ${MAX_ENTRIES} classes.`); return }
    setBusy(true); setProblem('')
    const ok = await onSave(entries)
    setBusy(false)
    if (!ok) { setProblem(NOT_SAVED); return }
    capture('timetable_class_added', { weekly, entries: entries.length })
    onClose()
  }
  return (
    <Sheet title="Add a class" onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <div><label htmlFor="class-title" className={field}>Name</label><input id="class-title" value={title} maxLength={200} onChange={e => setTitle(e.target.value)} placeholder="Cognitive Psychology" className={input} /></div>
        <div className="grid grid-cols-2 min-[480px]:grid-cols-3 gap-3">
          <div className="col-span-2 min-[480px]:col-span-1"><label htmlFor="class-date" className={field}>{weekly ? 'First date' : 'Date'}</label><input id="class-date" type="date" value={date} onChange={e => setDate(e.target.value)} className={input} /></div>
          <div><label htmlFor="class-start" className={field}>Starts</label><input id="class-start" type="time" value={start} onChange={e => setStart(e.target.value)} className={input} /></div>
          <div><label htmlFor="class-end" className={field}>Ends</label><input id="class-end" type="time" value={end} onChange={e => setEnd(e.target.value)} className={input} /></div>
        </div>
        <label className="flex items-center gap-3 min-h-10 text-[14px] cursor-pointer"><input type="checkbox" checked={weekly} onChange={e => setWeekly(e.target.checked)} className="w-5 h-5 accent-brand-600" />Every week</label>
        {weekly && <div><label htmlFor="class-until" className={field}>Last date</label><input id="class-until" type="date" value={until} onChange={e => setUntil(e.target.value)} className={input} /><p className="text-[13px] dark:text-white/65 text-gray-600 mt-1">Up to 6 months from the first date.</p></div>}
        <div><label htmlFor="class-room" className={field}>Room (optional)</label><input id="class-room" value={where} maxLength={200} onChange={e => setWhere(e.target.value)} className={input} /></div>
        <p role="alert" className={problem ? 'text-[14px]' : 'sr-only'}>{problem}</p>
        <button type="submit" disabled={busy || !title.trim()} className={primary}>{busy ? 'Saving' : 'Add class'}</button>
      </form>
    </Sheet>
  )
}
