'use client'

// Places inside a lecture's notes (components/LectureNotes.tsx) for the study
// tools. Each returns nothing when its switches are off or in the Windows app,
// and asks the server for nothing until a button is pressed.
import { useEffect, useMemo, useState } from 'react'
import type { NotesSection } from '@/lib/lectureNotes'
import { createClient } from '@/lib/supabase'
import { markTold, NOTE_LANGUAGES, studyTool, type TranslatedSection, type Trouble } from '@/lib/studyTools'
import { useStudyTool } from '@/lib/useStudyTool'
import { primary, quiet } from '@/components/GroupUi'
import { Making, small, TroubleNote, useTold } from '@/components/lecture/StudyBits'

type View = 'full' | 'short' | 'minute' | 'language'
const NAMES: Record<View, string> = { full: 'Full', short: 'Short', minute: 'One minute', language: 'My language' }
const ABOUT = { short: 'About a third as long, with the main ideas.', minute: 'The main ideas, in about a minute of reading.' }
const text = 'text-[calc(0.875rem*var(--df-scale))] leading-relaxed'

/**
 * Once, above the notes. onOther says whether another version is showing, so
 * the full notes below can step aside.
 */
export function NoteExtras({ sessionId, sections, onOther }: { sessionId: string; sections: NotesSection[]; onOther?: (showing: boolean) => void }): React.ReactNode {
  const lengths = useStudyTool('note_lengths'), languages = useStudyTool('notes_language')
  const [view, setView] = useState<View>('full')
  const [lang, setLang] = useState('')
  // What came back, under the notes it was made from: change a note and the
  // old short version is no longer shown as if it were current.
  const [made, setMade] = useState<Record<string, NotesSection[] | TranslatedSection[]>>({})
  const [busy, setBusy] = useState(false)
  const [trouble, setTrouble] = useState<Trouble | null>(null)
  const [told, setTold] = useTold()
  const notesKey = useMemo(() => JSON.stringify(sections), [sections])
  const keyOf = (v: View, l: string) => `${v}:${v === 'language' ? l : ''}:${notesKey}`
  const result = made[keyOf(view, lang)]
  const showing = view !== 'full' && !!result
  useEffect(() => { onOther?.(showing) }, [showing, onOther])

  if ((!lengths && !languages) || !sections.some(s => s.points.length)) return null

  const make = async (v: View, l: string) => {
    if (busy || v === 'full' || (v === 'language' && !l) || made[keyOf(v, l)]) return
    setBusy(true); setTrouble(null); markTold(); setTold()
    const r = v === 'language'
      ? await studyTool<{ sections: TranslatedSection[] }>('translate', { session_id: sessionId, language: l })
      : await studyTool<{ sections: NotesSection[] }>('length', { session_id: sessionId, length: v })
    setBusy(false)
    if (r.ok) setMade(m => ({ ...m, [keyOf(v, l)]: r.sections })); else setTrouble(r.trouble)
  }
  const choose = async (v: View) => {
    if (busy) return
    setView(v); setTrouble(null)
    if (v === 'language' && !lang) {
      // Their translation language from Profile, looked up only now.
      const { data } = await createClient().from('profiles').select('translate_to').maybeSingle()
      const l = data?.translate_to as string | null
      if (l && l in NOTE_LANGUAGES) { setLang(l); if (told) void make(v, l) }
      return
    }
    // Pressing the button is asking for it, once they know where it goes.
    if (told) void make(v, lang)
  }
  const views: View[] = ['full', ...(lengths ? ['short', 'minute'] as const : []), ...(languages ? ['language'] as const : [])]
  const l = NOTE_LANGUAGES[lang]

  return (
    <div className="mb-4 print:hidden">
      <div role="group" aria-label="Which version of the notes" className="inline-flex flex-wrap gap-1 rounded-2xl p-1 dark:bg-white/[0.05] bg-black/[0.05]">
        {views.map(v => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => void choose(v)} disabled={busy} className={`min-h-10 px-3 rounded-xl text-[13px] font-medium transition-colors ${view === v ? 'dark:bg-white/[0.14] bg-white dark:text-white text-gray-900 shadow-sm' : 'dark:text-white/70 text-gray-700 dark:hover:text-white hover:text-gray-900'}`}>{NAMES[v]}</button>
        ))}
      </div>
      {view !== 'full' && (
        <div className="mt-3">
          {view === 'language' && (
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <label htmlFor={`lang-${sessionId}`} className="text-[14px] font-medium">Language</label>
              <select id={`lang-${sessionId}`} value={lang} disabled={busy} onChange={e => { setLang(e.target.value); setTrouble(null) }} className="min-h-10 px-3 rounded-xl text-[14px] dark:bg-[#1B1329] bg-white border dark:border-white/[0.12] border-black/[0.18]">
                <option value="" disabled>Choose one</option>
                {Object.entries(NOTE_LANGUAGES).map(([code, x]) => <option key={code} value={code}>{x.own} ({x.name})</option>)}
              </select>
            </div>
          )}
          {!result && !busy && !trouble && (view !== 'language' || l) && (
            <div>
              <p className={`${small} mb-2.5`}>{view === 'language' ? `Your notes in ${l.name}, beside the original.` : ABOUT[view as 'short' | 'minute']}{told ? '' : ' Your notes are sent to our server to make this.'}</p>
              <button type="button" onClick={() => void make(view, lang)} className={primary}>{view === 'language' ? `Show them in ${l.name}` : 'Make it'}</button>
            </div>
          )}
          <Making text={busy ? (view === 'language' ? 'Translating your notes. This can take up to half a minute.' : 'Making it. This takes about 10 seconds.') : ''} />
          <TroubleNote trouble={trouble} source={view === 'language' ? 'study_translate' : 'study_length'} retry={trouble?.reason === 'already_short' ? undefined : () => void make(view, lang)} />
          {result && view !== 'language' && (
            <div aria-live="polite" className="space-y-4">
              {(result as NotesSection[]).map((s, i) => (
                <div key={i}>
                  {s.heading && <p dir="auto" className="text-[calc(0.9375rem*var(--df-scale))] font-semibold dark:text-white/90 text-gray-900 mb-1">{s.heading}</p>}
                  <ul className="space-y-1.5 list-disc ps-5 marker:text-brand-500/60">{s.points.map((p, j) => <li key={j} dir="auto" className={`${text} dark:text-white/80 text-gray-800`}>{p}</li>)}</ul>
                </div>
              ))}
            </div>
          )}
          {result && view === 'language' && l && (
            <div className="space-y-5">
              {(result as TranslatedSection[]).map((s, i) => (
                <div key={i}>
                  {s.heading.original && <Both {...s.heading} lang={lang} heading />}
                  <ul className="divide-y dark:divide-white/[0.06] divide-black/[0.06]">{s.points.map((p, j) => <li key={j}><Both {...p} lang={lang} /></li>)}</ul>
                </div>
              ))}
            </div>
          )}
          {result && (
            <p className={`${small} mt-3`}>
              {view === 'language' ? 'Translated automatically, so it can be wrong. Go by the original if the two differ.' : 'Shortened automatically, so things are left out.'}
              {onOther ? '' : ' Your full notes are below.'}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

function Both({ original, text: translated, lang, heading }: { original: string; text: string | null; lang: string; heading?: boolean }) {
  const weight = heading ? 'font-semibold' : ''
  return (
    <div className="grid sm:grid-cols-2 gap-x-6 gap-y-1 py-2">
      {translated
        ? <p lang={lang === 'zh' ? 'zh-Hans' : lang} dir={NOTE_LANGUAGES[lang]?.rtl ? 'rtl' : 'ltr'} className={`${text} ${weight} dark:text-white/90 text-gray-900`}>{translated}</p>
        : <p className={small}>This line could not be translated safely, so only the original is shown.</p>}
      <p dir="auto" className={`${text} ${weight} dark:text-white/60 text-gray-600`}>{original}</p>
    </div>
  )
}

/** In the actions of one point. */
export function PointExtras({ sessionId, point }: { sessionId: string; point: string }): React.ReactNode {
  const on = useStudyTool('simpler')
  const [made, setMade] = useState<{ simple: string; example: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [trouble, setTrouble] = useState<Trouble | null>(null)
  const [told, setTold] = useTold()
  if (!on) return null
  const make = async () => {
    if (busy) return
    setBusy(true); setTrouble(null); markTold(); setTold()
    const r = await studyTool<{ simple: string; example: string }>('simpler', { session_id: sessionId, point })
    setBusy(false)
    if (r.ok) setMade(r); else setTrouble(r.trouble)
  }
  return (
    <div className="mt-2">
      {!made && (
        <>
          <button type="button" onClick={() => void make()} disabled={busy} className={quiet}>{busy ? 'Explaining…' : 'Explain more simply'}</button>
          {!told && <p className={`${small} mt-1.5`}>This note, and the ones around it, are sent to our server to do this.</p>}
        </>
      )}
      <div aria-live="polite">
        {made && (
          <div className="space-y-2.5">
            <div>
              <p className="text-[12px] font-semibold dark:text-brand-300 text-brand-700 mb-1">More simply</p>
              <p dir="auto" className={text}>{made.simple}</p>
            </div>
            {made.example && (
              <div className="rounded-xl dark:bg-white/[0.05] bg-black/[0.04] px-3.5 py-2.5">
                <p className="text-[12px] font-semibold mb-1">An everyday comparison, not from the lecture</p>
                <p dir="auto" className={text}>{made.example}</p>
              </div>
            )}
            <p className={small}>Written automatically. A comparison never fits perfectly, so go by the note itself.</p>
          </div>
        )}
      </div>
      <TroubleNote trouble={trouble} source="study_simpler" retry={() => void make()} />
    </div>
  )
}
