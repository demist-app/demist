// Study tools: ask a lecture a question, a quiz and cards, shorter or
// translated notes, one point more simply, and a module's exam sheet.
//
// - One POST: { action, ... }. Everything reads and writes AS THE STUDENT, so
//   row level security means only their own lectures and items are reachable.
// - A lecture free would keep closed is refused, and so is anything whose
//   switch is off (logic.ts FEATURES, a copy of web/lib/features.ts).
// - Things made once are saved in study_items and handed back for nothing.
//   Shorter and translated notes remember which notes they came from, and are
//   made again when those have changed.
// - Limits per day are counted from usage_events, which only ever grows, so
//   deleting an answer does not hand a question back. A failure costs the
//   student nothing; what it cost us is logged as study_<action>_failed.
// - Prompts, checks, limits and models are in logic.ts, which
//   web/scripts/test-study-tools.ts runs against the real model.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { groundedNotes, parseNotes, reminders, type NotesSection } from './lectureNotes.ts'
import {
  ABOUT_EXAM, ACTIONS, LANGUAGES, LENGTHS, MAX_QUESTION, ModelError, PER_DAY,
  actionAllowed, askLecture, capped, editedSections, explainSimply, hash, makeExamSheet, makeQuiz, moduleKey, openai, planOf, samePoint, shorten, switchOpen, translate,
  type Action, type ExamSheetBody, type Length, type ModuleLecture,
} from './logic.ts'

const ALLOWED_ORIGINS = ['https://demist.app', 'https://www.demist.app', 'http://localhost:3000', 'http://localhost:3001']
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DAY_MS = 86_400_000
// Below this a transcript is a test recording (NOTES_MIN_CHARS is for notes).
const MIN_TRANSCRIPT = 200
// A module is about 20 lectures. Beyond this the oldest are left out, because
// checking 40 long transcripts would use up the processor time allowed.
const MAX_LECTURES = 30

class Refuse extends Error { constructor(public reason: string, public extra: Record<string, unknown> = {}) { super(reason) } }
// Supabase resolves with an error instead of throwing; here a failure must stop.
function ok<T>(r: { data: T; error: { code?: string; message?: string } | null }, what: string): T {
  if (r.error) { console.error('study-tools:', what, r.error.code); throw new Refuse('server_error') }
  return r.data
}

serve(async (req) => {
  const origin = req.headers.get('origin')
  const CORS = {
    'Access-Control-Allow-Origin': origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  }
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS })

  const auth = req.headers.get('authorization')
  if (!auth?.startsWith('Bearer ')) return json({ error: 'unauthorized' }, 401)
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
  const { data: { user } } = await db.auth.getUser()
  if (!user) return json({ error: 'unauthorized' }, 401)

  const spent = { tokens: 0, cost: 0 }
  let action: Action | null = null, sessionId: string | null = null
  const log = async (made: boolean) => {
    if (!action || (!made && !spent.tokens)) return
    const { error } = await db.from('usage_events').insert({
      user_id: user.id, event_type: `study_${action}${made ? '' : '_failed'}`, provider: 'openai', session_id: sessionId,
      tokens_used: spent.tokens, cost_usd: spent.cost,
    })
    if (error) console.error('study-tools: usage insert', error.code)
  }

  try {
    const b = (await req.json().catch(() => null) ?? {}) as Record<string, unknown>
    if (!ACTIONS.includes(b.action as Action)) throw new Refuse('bad_request')
    action = b.action as Action

    const { data: profile } = await db.from('profiles').select('is_internal').eq('id', user.id).maybeSingle()
    const internal = profile?.is_internal === true
    if (!actionAllowed(action, internal)) throw new Refuse('not_open')
    const editsOn = switchOpen('edit_notes', internal)
    // A brake on hammering, not the student's limit. Opening saved things counts.
    const { data: rateOk } = await db.rpc('check_rate_limit', { p_key: `study-tools:${user.id}`, p_max: 120, p_window_minutes: 60 })
    if (!rateOk) throw new Refuse('rate_limited')

    const sub = ok(await db.from('subscriptions').select('plan, current_period_end').eq('user_id', user.id).maybeSingle(), 'subscription')
    const plan = planOf(sub, user.created_at)
    const perDay = PER_DAY[action][plan.pro ? 'pro' : 'free']
    const today = new Date(); today.setUTCHours(0, 0, 0, 0)
    // Called only when something new is about to be made.
    const spend = async (): Promise<number> => {
      const { count, error } = await db.from('usage_events').select('id', { count: 'exact', head: true })
        .eq('user_id', user.id).eq('event_type', `study_${action}`).gte('created_at', today.toISOString())
      if (error) { console.error('study-tools: usage count', error.code); throw new Refuse('server_error') }
      const left = perDay - (count ?? 0)
      if (left <= 0) throw new Refuse('daily_limit', { pro: plan.pro })
      // Requests sent all at once would all pass the count above, and failures
      // are not in it. This one is counted before the work.
      const { data: tries } = await db.rpc('check_rate_limit', { p_key: `study-${action}:${user.id}`, p_max: perDay * 2 + 5, p_window_minutes: 1440 })
      if (!tries) throw new Refuse('rate_limited')
      return left - 1
    }
    const call = openai(Deno.env.get('OPENAI_API_KEY')!, spent)
    const openFrom = plan.historyDays === null ? 0 : Date.now() - plan.historyDays * DAY_MS

    // Saves a made-once thing over the copy that was there, if any.
    const saveOnce = async (kind: string, ref: string, body: unknown) => {
      const row = { user_id: user.id, session_id: sessionId, kind, ref, body }
      const { error } = await db.from('study_items').insert(row)
      if (!error) return
      // 23505: already there, from before or from another tab just now.
      if (error.code !== '23505') { console.error('study-tools: save', kind, error.code); throw new Refuse('server_error') }
      const at = db.from('study_items').update({ body, created_at: new Date().toISOString() }).eq('user_id', user.id).eq('kind', kind).eq('ref', ref)
      ok(await (sessionId ? at.eq('session_id', sessionId) : at.is('session_id', null)), `replace ${kind}`)
    }
    const saved = async (kind: string, ref: string) => {
      const at = db.from('study_items').select('body').eq('user_id', user.id).eq('kind', kind).eq('ref', ref)
      return ok(await (sessionId ? at.eq('session_id', sessionId) : at.is('session_id', null)).maybeSingle(), `read ${kind}`)?.body
    }

    // ── A whole module ──────────────────────────────────────────────────────
    if (action === 'exam_sheet') {
      const key = moduleKey(String(b.module ?? '')).slice(0, 400)
      if (!key) throw new Refuse('bad_request')
      const mine: { id: string; name: string | null; subject: string | null; started_at: string }[] = []
      for (let from = 0; ; from += 1000) {
        const page = ok(await db.from('sessions').select('id, name, subject, started_at').eq('user_id', user.id).not('subject', 'is', null)
          .order('started_at').order('id').range(from, from + 999), 'lectures') ?? []
        mine.push(...page)
        if (page.length < 1000) break
      }
      const all = mine.filter(s => moduleKey(s.subject).slice(0, 400) === key && Date.parse(s.started_at) >= openFrom)
      const wanted = all.slice(-MAX_LECTURES), more = all.length - wanted.length
      const lectures: ModuleLecture[] = []
      // A few at a time: a term of transcripts is megabytes.
      for (let i = 0; i < wanted.length; i += 5) {
        const ids = wanted.slice(i, i + 5).map(s => s.id)
        const [rows, edits] = await Promise.all([
          db.from('sessions').select('id, summary, transcript').in('id', ids).then(r => ok(r, 'notes')),
          db.from('note_edits').select('session_id, doc').in('session_id', ids).then(r => ok(r, 'edits')),
        ])
        for (const s of wanted.slice(i, i + 5)) {
          const row = rows?.find(r => r.id === s.id)
          const sections = notesOf(row, editsOn && edits?.find(e => e.session_id === s.id)?.doc)
          if (!sections.length) continue
          lectures.push({
            id: s.id, name: s.name || s.subject || 'Lecture', date: s.started_at, sections: capped(sections, 12_000),
            exam: reminders(row?.transcript ?? null, 40).filter(r => ABOUT_EXAM.test(r)),
          })
        }
      }
      if (!lectures.length) throw new Refuse('no_notes')
      const from = await hash(JSON.stringify(lectures))
      const have = await saved('exam_sheet', key) as ExamSheetBody | undefined
      if (have?.from === from) return json({ ok: true, already: true, sheet: have })
      await spend()
      const sheet: ExamSheetBody = { ...await makeExamSheet(call, String(b.module).trim().replace(/\s+/g, ' ').slice(0, 120), lectures, from), ...(more && { more }) }
      await log(true)
      await saveOnce('exam_sheet', key, sheet)
      return json({ ok: true, sheet })
    }

    // ── One lecture ─────────────────────────────────────────────────────────
    if (typeof b.session_id !== 'string' || !UUID_RE.test(b.session_id)) throw new Refuse('bad_request')
    const lecture = ok(await db.from('sessions').select('id, transcript, summary, started_at').eq('id', b.session_id).eq('user_id', user.id).maybeSingle(), 'lecture')
    if (!lecture) throw new Refuse('not_found')
    if (Date.parse(lecture.started_at) < openFrom) throw new Refuse('locked')
    sessionId = lecture.id as string

    if (action === 'ask') {
      const question = String(b.question ?? '').replace(/\s+/g, ' ').trim()
      if (question.length < 2 || question.length > MAX_QUESTION) throw new Refuse('bad_request')
      const transcript = String(lecture.transcript ?? '').trim()
      if (transcript.length < MIN_TRANSCRIPT) throw new Refuse('no_transcript')
      const left = await spend()
      const a = await askLecture(call, transcript, question)
      await log(true)
      const body = { v: 1, question, ...a }
      // A request to write an essay is not something to keep.
      if (a.status === 'not_ours') return json({ ok: true, item: { id: null, body, stats: {}, created_at: new Date().toISOString() }, left })
      const { data: item, error } = await db.from('study_items').insert({ user_id: user.id, session_id: sessionId, kind: 'answer', body }).select('id, body, stats, created_at').single()
      // Paid for and on its way to the screen, so shown even if not kept.
      if (error) { console.error('study-tools: save answer', error.code); return json({ ok: true, unsaved: true, item: { id: null, body, stats: {}, created_at: new Date().toISOString() }, left }) }
      return json({ ok: true, item, left })
    }

    const edit = ok(await db.from('note_edits').select('doc').eq('session_id', sessionId).maybeSingle(), 'edits')
    const sections = capped(notesOf(lecture, editsOn && edit?.doc))
    if (!sections.length) throw new Refuse('no_notes')

    if (action === 'quiz') {
      const cols = 'id, kind, body, stats, created_at'
      const have = ok(await db.from('study_items').select(cols).eq('session_id', sessionId).in('kind', ['question', 'card']).order('created_at', { ascending: false }).limit(400), 'quiz') ?? []
      if (have.length && b.fresh !== true) return json({ ok: true, already: true, items: have })
      await spend()
      const { questions, cards } = await makeQuiz(call, sections, have.map(h => String(h.body?.question ?? h.body?.front ?? '')).filter(Boolean))
      if (questions.length < 3) throw new Refuse('too_little')
      await log(true)
      const set = crypto.randomUUID()
      const rows = [
        ...questions.map(q => ({ user_id: user.id, session_id: sessionId, kind: 'question', body: { v: 1, set, ...q } })),
        ...cards.map(c => ({ user_id: user.id, session_id: sessionId, kind: 'card', body: { v: 1, set, ...c } })),
      ]
      const items = ok(await db.from('study_items').insert(rows).select(cols), 'save quiz')
      return json({ ok: true, items: [...(items ?? []), ...have] })
    }

    if (action === 'length' || action === 'translate') {
      const ref = String(action === 'length' ? b.length : b.language)
      if (action === 'length' ? !LENGTHS.includes(ref as Length) : !Object.hasOwn(LANGUAGES, ref)) throw new Refuse('bad_request')
      const kind = action === 'length' ? 'length' : 'translation'
      const from = await hash(JSON.stringify(sections))
      const have = await saved(kind, ref) as { from?: string; sections?: unknown } | undefined
      if (have?.from === from) return json({ ok: true, already: true, sections: have.sections })
      await spend()
      const made = action === 'length' ? await shorten(call, sections, ref as Length) : await translate(call, sections, ref)
      if (!made) throw new Refuse('already_short')
      await log(true)
      await saveOnce(kind, ref, { v: 1, from, sections: made })
      return json({ ok: true, sections: made })
    }

    // simpler
    const point = String(b.point ?? '').replace(/\s+/g, ' ').trim()
    const section = sections.find(s => s.points.some(p => samePoint(p, point)))
    // Only a point really in the notes, so this is not a general assistant.
    if (!point || !section) throw new Refuse('point_changed')
    const ref = await hash(point)
    const have = await saved('simpler', ref)
    if (have) return json({ ok: true, already: true, ...have })
    await spend()
    const made = await explainSimply(call, point, section)
    await log(true)
    await saveOnce('simpler', ref, { v: 1, point, ...made })
    return json({ ok: true, ...made })
  } catch (e) {
    await log(false)
    // 200 with a reason: supabase-js hides the body of anything else.
    if (e instanceof Refuse) return json({ ok: false, reason: e.reason, ...e.extra })
    if (e instanceof ModelError) return json({ ok: false, reason: e.reason })
    console.error('study-tools:', (e as Error)?.name)
    return json({ ok: false, reason: 'server_error' })
  }
})

/** What the student sees as their notes: their own version, or the checked original. doc is false when that is switched off. */
function notesOf(row: { summary: string | null; transcript: string | null } | null | undefined, doc: unknown): NotesSection[] {
  const edited = editedSections(doc)
  if (doc) return edited
  const notes = parseNotes(row?.summary)
  return notes ? groundedNotes(notes, row?.transcript ?? null) : []
}
