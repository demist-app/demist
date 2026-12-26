// Inside a lecture's notes: shorter and translated versions, and what can be
// done with one point. As web/components/lecture/{NoteExtras,NotePoint}.tsx.
import { useEffect, useMemo, useState } from 'react'
import { Pressable, View } from 'react-native'
import { supabase } from '../../lib/supabase'
import { usePrefs } from '../../lib/prefs'
import { capture } from '../../lib/analytics'
import { studyTool } from '../../lib/studyTools'
import type { NotesSection } from '../../lib/shared/lectureNotes'
import type { NoteSource } from '../../lib/shared/noteSource'
import { NOTE_LANGUAGES, type TranslatedSection, type Trouble } from '../../lib/shared/studyToolRules'
import { Button, Chip, haptic, T } from '../ui'
import { Making, TroubleNote } from '../bits'

type View_ = 'full' | 'short' | 'minute' | 'language'
const NAMES: Record<View_, string> = { full: 'Full', short: 'Short', minute: 'One minute', language: 'My language' }

/** Above the notes. onOther says whether another version is showing, so the full notes can step aside. */
export function NoteVersions({ sessionId, sections, onOther }: { sessionId: string; sections: NotesSection[]; onOther: (showing: boolean) => void }) {
  const { c } = usePrefs()
  const [view, setView] = useState<View_>('full')
  const [lang, setLang] = useState('')
  // What came back, under the notes it was made from: change a note and the
  // old short version is no longer shown as if it were current.
  const [made, setMade] = useState<Record<string, NotesSection[] | TranslatedSection[]>>({})
  const [busy, setBusy] = useState(false)
  const [trouble, setTrouble] = useState<Trouble | null>(null)
  const notesKey = useMemo(() => JSON.stringify(sections), [sections])
  const keyOf = (v: View_, l: string) => `${v}:${v === 'language' ? l : ''}:${notesKey}`
  const result = made[keyOf(view, lang)]
  const showing = view !== 'full' && !!result
  useEffect(() => { onOther(showing) }, [showing, onOther])
  if (!sections.some(s => s.points.length)) return null

  const make = async (v: View_, l: string) => {
    if (busy || v === 'full' || (v === 'language' && !l) || made[keyOf(v, l)]) return
    setBusy(true); setTrouble(null)
    const r = v === 'language'
      ? await studyTool<{ sections: TranslatedSection[] }>('translate', { session_id: sessionId, language: l })
      : await studyTool<{ sections: NotesSection[] }>('length', { session_id: sessionId, length: v })
    setBusy(false)
    if (r.ok) setMade(m => ({ ...m, [keyOf(v, l)]: r.sections })); else setTrouble(r.trouble)
  }
  const choose = async (v: View_) => {
    if (busy) return
    setView(v); setTrouble(null)
    if (v === 'language' && !lang) {
      // Their translation language from the website's Profile page, if set.
      const { data } = await supabase.from('profiles').select('translate_to').maybeSingle()
      const l = data?.translate_to as string | null
      if (l && l in NOTE_LANGUAGES) { setLang(l); void make(v, l) }
      return
    }
    void make(v, lang)
  }
  const l = NOTE_LANGUAGES[lang]

  return (
    <View style={{ marginBottom: 18 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel="Which version of the notes">
        {(Object.keys(NAMES) as View_[]).map(v => <Chip key={v} label={NAMES[v]} selected={view === v} onPress={() => void choose(v)} />)}
      </View>
      {view === 'language' ? (
        <View style={{ marginTop: 14, gap: 8 }}>
          <T size={13} weight={600} tone="muted">Which language?</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel="Language">
            {Object.entries(NOTE_LANGUAGES).map(([code, x]) => <Chip key={code} label={`${x.own} (${x.name})`} selected={lang === code} onPress={() => { if (busy) return; setLang(code); setTrouble(null); void make('language', code) }} />)}
          </View>
        </View>
      ) : null}
      <Making busy={busy} text={busy ? (view === 'language' ? 'Translating your notes. This can take up to half a minute.' : 'Making it. This takes about 10 seconds.') : ''} />
      <TroubleNote trouble={trouble} source={view === 'language' ? 'study_translate' : 'study_length'} retry={trouble?.reason === 'already_short' ? undefined : () => void make(view, lang)} />
      {showing && view !== 'language' ? (
        <View style={{ marginTop: 18, gap: 20 }} accessibilityLiveRegion="polite">
          {(result as NotesSection[]).map((s, i) => <PlainSection key={i} s={s} />)}
        </View>
      ) : null}
      {showing && view === 'language' && l ? (
        <View style={{ marginTop: 18, gap: 18 }}>
          {(result as TranslatedSection[]).map((s, i) => (
            <View key={i} style={{ gap: 12 }}>
              {[...(s.heading.original ? [{ ...s.heading, head: true }] : []), ...s.points.map(p => ({ ...p, head: false }))].map((p, j) => (
                <View key={j} style={{ gap: 4, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: c.border }}>
                  {p.text ? <T size={p.head ? 20 : 18} weight={p.head ? 700 : 400} selectable style={l.rtl ? { writingDirection: 'rtl', textAlign: 'right' } : undefined}>{p.text}</T>
                    : <T size={13} tone="muted">This line could not be translated safely, so only the original is shown.</T>}
                  <T size={15} weight={p.head ? 600 : 400} tone="muted">{p.original}</T>
                </View>
              ))}
            </View>
          ))}
        </View>
      ) : null}
      {showing ? <T size={13} tone="muted" style={{ marginTop: 14 }}>{view === 'language' ? 'Translated automatically, so it can be wrong. Go by the original if the two differ.' : 'Shortened automatically, so things are left out.'}</T> : null}
    </View>
  )
}

function PlainSection({ s }: { s: NotesSection }) {
  return (
    <View style={{ gap: 10 }}>
      {s.heading ? <T size={20} weight={700} accessibilityRole="header" style={{ letterSpacing: -0.3 }}>{s.heading}</T> : null}
      {s.points.map((p, j) => <View key={j} style={{ flexDirection: 'row', gap: 10 }}><T size={18} tone="accent">•</T><T size={18} selectable style={{ flex: 1 }}>{p}</T></View>)}
    </View>
  )
}

const lastWords = (s: string, n = 220) => (s.length <= n ? s : `… ${s.slice(-n).replace(/^\S*\s/, '')}`)
const firstWords = (s: string, n = 220) => (s.length <= n ? s : `${s.slice(0, n).replace(/\s\S*$/, '')} …`)

export function NotePoint({ sessionId, point, source }: {
  sessionId: string; point: string
  /** Looks the point up in the transcript. null: the student's own line, which nobody said. */
  source: (() => NoteSource | null) | null
}) {
  const { c } = usePrefs()
  const [open, setOpen] = useState(false)
  const [found, setFound] = useState<NoteSource | null>(null)
  const [made, setMade] = useState<{ simple: string; example: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [trouble, setTrouble] = useState<Trouble | null>(null)
  const flip = () => {
    haptic.tap()
    if (!open && source) { const f = source(); setFound(f); capture('note_source_opened', { found: !!f, platform: 'ios' }) }
    setOpen(!open)
  }
  const simpler = async () => {
    if (busy) return
    setBusy(true); setTrouble(null)
    const r = await studyTool<{ simple: string; example: string }>('simpler', { session_id: sessionId, point })
    setBusy(false)
    if (r.ok) setMade(r); else setTrouble(r.trouble)
  }
  return (
    <View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <T size={18} tone="accent">•</T>
        <T size={18} selectable style={{ flex: 1 }}>{point}</T>
        <Pressable onPress={flip} hitSlop={8} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${open ? 'Less' : 'More'} about: ${point.slice(0, 80)}`}
          style={{ minWidth: 40, minHeight: 32, alignItems: 'flex-end', justifyContent: 'center', alignSelf: 'flex-start' }}>
          <T size={13} weight={600} tone="accent">{open ? 'Less' : 'More'}</T>
        </Pressable>
      </View>
      {open ? (
        <View style={{ marginTop: 8, marginBottom: 6, marginLeft: 4, paddingLeft: 14, borderLeftWidth: 2, borderLeftColor: c.accentBorder, gap: 8 }}>
          {source ? (found ? (
            <>
              <T size={13} weight={600} tone="accent">Where this was said</T>
              <T selectable tone="muted">{found.before ? `${lastWords(found.before)} ` : ''}<T weight={600}>{found.said}</T>{found.after ? ` ${firstWords(found.after)}` : ''}</T>
              <T size={13} tone="muted">From your transcript, found by matching words. It may not be the exact moment.</T>
            </>
          ) : <T size={14} tone="muted">There is no one place in the transcript that clearly matches this. Try the transcript itself.</T>) : null}
          {made ? (
            <View style={{ gap: 8 }} accessibilityLiveRegion="polite">
              <T size={13} weight={600} tone="accent">More simply</T>
              <T size={16} selectable>{made.simple}</T>
              {made.example ? (
                <View style={{ backgroundColor: c.fill, borderRadius: 12, padding: 12, gap: 2 }}>
                  <T size={13} weight={600}>An everyday comparison, not from the lecture</T>
                  <T>{made.example}</T>
                </View>
              ) : null}
              <T size={13} tone="muted">Written automatically. A comparison never fits perfectly, so go by the note itself.</T>
            </View>
          ) : <Button kind="secondary" label={busy ? 'Explaining…' : 'Explain more simply'} loading={busy} onPress={() => void simpler()} style={{ minHeight: 44, alignSelf: 'flex-start' }} />}
          <TroubleNote trouble={trouble} source="study_simpler" retry={() => void simpler()} />
        </View>
      ) : null}
    </View>
  )
}
