import { createHash, randomBytes } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { requestUser } from '@/lib/supabase-server'
import { createAdminClient } from '@/lib/supabaseAdmin'
import { captureServer } from '@/lib/serverCapture'
import { fileReport } from '@/lib/reports'
import { sharingRefusal } from '@/lib/sharingRules'
import { featureAllowed } from '@/lib/features'
import { limitsFor, resolveEntitlement, type SubscriptionRow } from '@/lib/entitlementRules'
import { groundedNotes, parseNotes, reminders, type NotesSection } from '@/lib/lectureNotes'
import { editedSections } from '@/lib/noteEditsServer'
import { buildSheet, groupingFrom, numberPoints, resolveGrouping, wordOverlap, type StoredGrouping } from '@/lib/classSheet'
import { collidesWith } from '@/lib/termSimilarity'
import {
  GROUP_NAME_MAX, POINT_MAX, SHOWN_NAME_MAX, askAnswered, parseTyped, placeAsk, sectionRefs,
  type ClassWord, type GroupCard, type GroupView, type LectureAsk, type SectionAsk, type SheetView,
} from '@/lib/groups'

// Study groups (migration 048). The tables cannot be reached from a browser
// at all, so this route is the only way in, and every read and write below
// checks membership first. Notes are copied HERE from the student's own saved
// lecture, never taken from the request, so class notes are real Demist notes
// or clearly typed ones.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CODE = /^[A-Za-z0-9_-]{16,40}$/
const DAY = 86_400_000
const SAME_START_MS = 20 * 60_000
// Measured on labelled notes: the same lecture shares 18% of words and up,
// different lectures 11% at most (2026-12-23).
const SAME_WORDS_TIMED = 0.12
const SAME_WORDS_UNTIMED = 0.25
const MAX_WORDS = 80
const EDITED_MAX = 40_000

type Admin = ReturnType<typeof createAdminClient>
class Refuse extends Error { constructor(public code: string, public status = 400) { super(code) } }

const uuid = (v: unknown): string => { if (typeof v !== 'string' || !UUID.test(v)) throw new Refuse('bad_request'); return v }
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v : '').replace(/\s+/g, ' ').trim().slice(0, max)
// Supabase resolves with an error instead of throwing; here a failure must stop.
function ok<T>(r: { data: T; error: { code?: string; message?: string } | null }): T {
  if (r.error) { console.error('groups:', r.error.code, r.error.message); throw new Refuse('failed', 500) }
  return r.data
}

// Asking the group needs migration 051. Until it is there these give null and
// everything else carries on.
const NOT_THERE = ['PGRST205', '42P01']
async function asking<T>(q: PromiseLike<{ data: T; error: { code?: string; message?: string } | null }>): Promise<T | null> {
  const r = await q
  return r.error && NOT_THERE.includes(r.error.code ?? '') ? null : ok(r)
}

// Anyone may always leave, take back what they wrote, or report something.
const ALWAYS = ['leave', 'withdraw', 'remove_point', 'report']

// The website signs in with cookies, the iPhone app with its access token.
async function who(req: NextRequest, action?: string) {
  const { supabase, user } = await requestUser(req)
  if (!user) throw new Refuse('signed_out', 401)
  const admin = createAdminClient()
  const p = ok(await admin.from('profiles').select('is_internal').eq('id', user.id).maybeSingle())
  if (!featureAllowed('groups', p?.is_internal === true)) throw new Refuse('not_open', 403)
  const no = action && ALWAYS.includes(action) ? null : await sharingRefusal(admin, user.id)
  if (no) throw new Refuse(no, 403)
  return { supabase, user, admin }
}

// `evenIfHidden`: a group taken down after a report can still be left.
async function membership(admin: Admin, groupId: string, userId: string, evenIfHidden = false) {
  const m = ok(await admin.from('study_group_members').select('id, role, shown_name, agreed_at, last_seen_at, study_groups(hidden_at)').eq('group_id', groupId).eq('user_id', userId).maybeSingle())
  if (!m) throw new Refuse('not_found', 404)
  if (!evenIfHidden && (m.study_groups as unknown as { hidden_at: string | null } | null)?.hidden_at) throw new Refuse('removed', 410)
  return m as unknown as { id: string; role: string; shown_name: string | null; agreed_at: string | null; last_seen_at: string | null }
}

async function lectureFor(admin: Admin, lectureId: string, userId: string, evenIfHidden = false) {
  const l = ok(await admin.from('group_lectures').select('id, group_id, title, held_at, created_at, grouping, grouping_from, hidden_at').eq('id', lectureId).maybeSingle())
  if (!l) throw new Refuse('not_found', 404)
  const member = await membership(admin, l.group_id as string, userId, evenIfHidden)
  if (l.hidden_at && !evenIfHidden) throw new Refuse('removed', 410)
  return { lecture: l, member }
}

async function historyDays(admin: Admin, userId: string, createdAt: string): Promise<number | null> {
  const sub = ok(await admin.from('subscriptions').select('plan, current_period_end, stripe_customer_id, stripe_subscription_id, store_transaction_id, org_code').eq('user_id', userId).maybeSingle())
  return limitsFor(resolveEntitlement(sub as SubscriptionRow | null, createdAt).plan, createdAt).historyDays
}
// Counted from when it reached the group, so notes added late can still be read.
const isLocked = (l: { held_at: string; created_at: string }, days: number | null) =>
  days !== null && Math.max(Date.parse(l.held_at), Date.parse(l.created_at)) < Date.now() - days * DAY

// One student's own notes for one lecture, in the form the notes panel shows:
// their changed version when there is one.
async function ownNotes(admin: Admin, supabase: Awaited<ReturnType<typeof requestUser>>['supabase'], sessionId: string, userId: string) {
  const s = ok(await admin.from('sessions').select('id, name, subject, summary, transcript, started_at, source').eq('id', sessionId).eq('user_id', userId).maybeSingle())
  if (!s) throw new Refuse('not_found', 404)
  const notes = parseNotes(s.summary as string | null)
  const transcript = (s.transcript as string | null) ?? null
  const edit = notes ? await editedSections(supabase, sessionId, userId) : null
  if (edit?.failed) throw new Refuse('failed', 500)
  const sections = edit?.sections ?? (notes ? groundedNotes(notes, transcript) : [])
  if (!sections.length) throw new Refuse('no_notes', 409)
  // Everything here goes to be combined, and pasted text has no natural end.
  if (edit?.sections && JSON.stringify(sections).length > EDITED_MAX) throw new Refuse('too_long', 409)
  const terms = ok(await admin.from('terms').select('term, definition').eq('session_id', s.id).eq('user_id', userId).order('created_at').limit(MAX_WORDS)) ?? []
  return {
    id: s.id as string, sections, reminders: reminders(transcript), heldAt: s.started_at as string,
    // Only a live recording's start is the lecture's start.
    timed: !s.source || s.source === 'live',
    title: text(s.name || s.subject, 200) || 'Lecture',
    words: terms.map(t => ({ term: String(t.term).slice(0, 120), definition: String(t.definition).slice(0, 600) })) as ClassWord[],
  }
}

interface Contributed { id: string; sections: NotesSection[] }
function sheetOf(contributions: Contributed[], grouping: unknown) {
  const points = numberPoints(contributions)
  const sections = buildSheet(points, resolveGrouping(points, grouping as StoredGrouping | null))
  return { sections, refs: sectionRefs(sections, points) }
}

async function requestFor(admin: Admin, requestId: string, userId: string, evenIfHidden = false) {
  const r = ok(await admin.from('group_requests').select('id, group_id, user_id, kind, answered_by, lecture_id').eq('id', requestId).maybeSingle())
  if (!r) throw new Refuse('not_found', 404)
  const member = await membership(admin, r.group_id as string, userId, evenIfHidden)
  if (r.lecture_id) await lectureFor(admin, r.lecture_id as string, userId, evenIfHidden)
  return { request: r, member }
}

const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Europe/London' })
// Notes have just gone in: is this the lecture someone was asking for? Never
// stops the notes themselves.
async function markAnswered(admin: Admin, a: { group: string; user: string; lecture: string; title: string; heldAt: string; requestId: string | null }) {
  try {
    let q = admin.from('group_requests').select('id, title, not_lecture').eq('group_id', a.group).eq('kind', 'lecture').is('answered_by', null)
    q = a.requestId ? q.eq('id', a.requestId) : q.eq('held_on', dayOf(a.heldAt)).neq('user_id', a.user)
    const open = ((await asking(q)) ?? []).filter(r => a.requestId || r.not_lecture !== a.lecture) as { id: string; title: string }[]
    const hit = askAnswered(open, a.title)
    if (!hit) return
    ok(await admin.from('group_requests').update({ answered_by: a.lecture, answered_at: new Date().toISOString() }).eq('id', hit.id).is('answered_by', null))
    await captureServer(a.user, 'group_ask_answered', { kind: 'lecture', chosen: !!a.requestId })
  } catch (e) { console.error('groups: answering a request', (e as Error)?.message) }
}

function refused(e: unknown) {
  if (e instanceof Refuse) return NextResponse.json({ error: e.code }, { status: e.status })
  console.error('groups:', (e as Error)?.message)
  return NextResponse.json({ error: 'failed' }, { status: 500 })
}

const versionOf = (s: { sections: NotesSection[]; reminders: string[] }) => createHash('sha256').update(JSON.stringify([s.sections, s.reminders])).digest('hex').slice(0, 24)

export async function GET(req: NextRequest) {
  try {
    const { supabase, user, admin } = await who(req)
    const q = req.nextUrl.searchParams
    // People this reader has blocked, as member ids. Kept on their phone, and
    // applied here so what those people wrote never reaches it.
    const blockedIn = (members: { id?: unknown; user_id: unknown }[] | null) => {
      const ids = new Set((q.get('without') ?? '').split(',').slice(0, 200))
      return new Set((members ?? []).filter(m => m.user_id !== user.id && ids.has(m.id as string)).map(m => m.user_id as string))
    }

    if (q.get('lecture')) {
      const { lecture: l, member: me } = await lectureFor(admin, uuid(q.get('lecture')), user.id)
      const [group, rows, members, days, asked] = await Promise.all([
        admin.from('study_groups').select('name').eq('id', l.group_id).single().then(ok),
        admin.from('group_contributions').select('id, user_id, session_id, sections, reminders, words').eq('lecture_id', l.id).order('created_at').order('id').then(ok),
        admin.from('study_group_members').select('id, user_id, shown_name').eq('group_id', l.group_id).then(ok),
        historyDays(admin, user.id, user.created_at),
        asking(admin.from('group_requests').select('id, user_id, refs, group_request_points(id, user_id, body, created_at)').eq('lecture_id', l.id).order('created_at')),
      ])
      const everyone = rows ?? []
      const blocked = blockedIn(members)
      const contributions = everyone.filter(c => !blocked.has(c.user_id as string))
      const locked = isLocked(l as { held_at: string; created_at: string }, days)
      const nameOf = new Map((members ?? []).map(m => [m.user_id as string, m.shown_name as string | null]))
      const mine = contributions.find(c => c.user_id === user.id)
      const sheet = sheetOf(contributions as Contributed[], l.grouping)
      const asks: SectionAsk[] | null = asked && asked.filter(r => !blocked.has(r.user_id as string)).map(r => ({
        id: r.id as string, section: placeAsk(sheet.refs, r.refs as string[]), mine: r.user_id === user.id,
        points: r.group_request_points.filter(p => !blocked.has(p.user_id as string)).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
          .map(p => ({ id: p.id as string, text: p.body as string, by: nameOf.get(p.user_id as string) ?? null, mine: p.user_id === user.id })),
      }))
      const words: ClassWord[] = []
      for (const c of contributions) for (const w of (c.words as ClassWord[]) ?? []) if (!collidesWith(w.term, words.map(x => x.term))) words.push(w)
      const remind: string[] = []
      const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
      for (const c of contributions) for (const r of (c.reminders as string[]) ?? []) if (!remind.some(x => norm(x) === norm(r))) remind.push(r)
      const view: SheetView = {
        id: l.id, groupId: l.group_id, groupName: group!.name, title: l.title, heldAt: l.held_at, locked,
        people: contributions.length,
        names: contributions.map(c => nameOf.get(c.user_id as string)).filter((n): n is string => !!n),
        mine: mine ? (mine.session_id ? 'demist' : 'typed') : null,
        sections: locked ? [] : sheet.sections, keys: locked ? [] : sheet.refs.map(r => r[0] ?? ''),
        asks: locked ? null : asks, agreed: !!me.agreed_at, owner: me.role === 'owner',
        reminders: locked ? [] : remind.slice(0, 20),
        words: locked ? [] : words.sort((a, b) => a.term.localeCompare(b.term)),
        stale: everyone.length > 1 && l.grouping_from !== groupingFrom(everyone.map(c => c.id as string)),
        blocked: everyone.length - contributions.length,
      }
      return NextResponse.json(view)
    }

    if (q.get('group')) {
      const id = uuid(q.get('group'))
      const me = await membership(admin, id, user.id)
      const [group, members, lectures, days, code, asked] = await Promise.all([
        admin.from('study_groups').select('name, invite_code').eq('id', id).single().then(ok),
        admin.from('study_group_members').select('id, user_id, shown_name, role').eq('group_id', id).order('joined_at').then(ok),
        admin.from('group_lectures').select('id, title, held_at, created_at, group_contributions(user_id, created_at)').eq('group_id', id).is('hidden_at', null).order('held_at', { ascending: false }).then(ok),
        historyDays(admin, user.id, user.created_at),
        supabase.rpc('my_referral_code'),
        asking(admin.from('group_requests').select('id, user_id, title, held_on, answered_by, answered_at').eq('group_id', id).eq('kind', 'lecture').order('created_at', { ascending: false }).limit(200)),
      ])
      const nameOf = new Map((members ?? []).map(m => [m.user_id as string, m.shown_name as string | null]))
      const blocked = blockedIn(members)
      // Open ones for everyone; an answer is shown to whoever asked, for a week.
      const asks: LectureAsk[] | null = asked && asked
        .filter(r => !blocked.has(r.user_id as string) && (!r.answered_by || (r.user_id === user.id && Date.parse(r.answered_at as string) > Date.now() - 7 * DAY)))
        .map(r => ({
          id: r.id as string, title: r.title as string, heldOn: r.held_on as string, by: nameOf.get(r.user_id as string) ?? null, mine: r.user_id === user.id,
          answer: r.answered_by ? { id: r.answered_by as string, title: (lectures ?? []).find(l => l.id === r.answered_by)?.title ?? 'Lecture' } : null,
        }))
      const seen = me.last_seen_at ? Date.parse(me.last_seen_at) : 0
      const view: GroupView = {
        id, name: group!.name, inviteCode: group!.invite_code, refCode: typeof code.data === 'string' ? code.data : null,
        owner: me.role === 'owner', agreed: !!me.agreed_at, shownName: me.shown_name, historyDays: days, asks,
        members: (members ?? []).map(m => ({ id: m.id, name: m.shown_name, owner: m.role === 'owner', me: m.user_id === user.id })),
        lectures: (lectures ?? []).map(l => {
          const cs = (l.group_contributions ?? []) as { user_id: string; created_at: string }[]
          return {
            id: l.id, title: l.title, heldAt: l.held_at, people: cs.length, mine: cs.some(c => c.user_id === user.id),
            fresh: cs.some(c => c.user_id !== user.id && Date.parse(c.created_at) > seen),
            locked: isLocked(l as { held_at: string; created_at: string }, days),
          }
        }),
      }
      ok(await admin.from('study_group_members').update({ last_seen_at: new Date().toISOString() }).eq('id', me.id))
      return NextResponse.json(view)
    }

    const mine = ok(await admin.from('study_group_members')
      .select('last_seen_at, study_groups(id, name, hidden_at, study_group_members(count), group_lectures(title, held_at, hidden_at, group_contributions(user_id, created_at)))').eq('user_id', user.id)) ?? []
    const groups: GroupCard[] = mine.filter(m => !(m.study_groups as unknown as { hidden_at: string | null }).hidden_at).map(m => {
      const g = m.study_groups as unknown as { id: string; name: string; study_group_members: { count: number }[]; group_lectures: { title: string; held_at: string; hidden_at: string | null; group_contributions: { user_id: string; created_at: string }[] }[] }
      const seen = m.last_seen_at ? Date.parse(m.last_seen_at as string) : 0
      const ls = g.group_lectures.filter(l => !l.hidden_at).sort((a, b) => Date.parse(b.held_at) - Date.parse(a.held_at))
      return {
        id: g.id, name: g.name, members: g.study_group_members[0]?.count ?? 1, lectures: ls.length, latest: ls[0]?.title ?? null,
        fresh: ls.filter(l => l.group_contributions.some(c => c.user_id !== user.id && Date.parse(c.created_at) > seen)).length,
      }
    }).sort((a, b) => b.fresh - a.fresh || a.name.localeCompare(b.name))
    return NextResponse.json({ groups })
  } catch (e) { return refused(e) }
}

export async function POST(req: NextRequest) {
  try {
    const b = (await req.json().catch(() => null) ?? {}) as Record<string, unknown>
    const action = String(b.action ?? '')
    const { supabase, user, admin } = await who(req, action)
    const done = (body: Record<string, unknown> = {}) => NextResponse.json({ ok: true, ...body })
    const limit = async (key: string, max: number) => {
      if (!ok(await supabase.rpc('check_rate_limit', { p_key: `groups-${key}:${user.id}`, p_max: max, p_window_minutes: 60 }))) throw new Refuse('rate_limited', 429)
    }
    const owner = async (groupId: string) => { if ((await membership(admin, groupId, user.id)).role !== 'owner') throw new Refuse('not_owner', 403) }
    const newCode = () => randomBytes(18).toString('base64url')
    const shown = () => text(b.shownName, SHOWN_NAME_MAX) || null

    switch (action) {
      case 'create': {
        await limit('create', 10)
        const name = text(b.name, GROUP_NAME_MAX)
        if (!name) throw new Refuse('bad_request')
        const id = ok(await admin.rpc('group_create', { p_user: user.id, p_name: name, p_code: newCode(), p_shown: shown() }))
        if (!id) throw new Refuse('too_many', 409)
        await captureServer(user.id, 'group_created', {})
        return done({ id })
      }
      case 'join': {
        await limit('join', 30)
        const code = String(b.code ?? '')
        if (!CODE.test(code)) throw new Refuse('unknown', 404)
        const r = (ok(await admin.rpc('group_join', { p_user: user.id, p_code: code, p_shown: shown() })) as { status: string; group_id: string | null }[])[0]
        if (!r?.group_id) throw new Refuse(r?.status ?? 'unknown', r?.status === 'unknown' ? 404 : 409)
        if (r.status === 'joined') await captureServer(user.id, 'group_joined', { new_account: Date.now() - Date.parse(user.created_at) < DAY })
        return done({ id: r.group_id, status: r.status })
      }
      case 'leave': {
        const g = uuid(b.groupId)
        await membership(admin, g, user.id, true)
        ok(await admin.rpc('group_part', { p_user: user.id, p_group: g, p_keep_notes: b.keepNotes === true }))
        await captureServer(user.id, 'group_left', { kept_notes: b.keepNotes === true })
        return done()
      }
      case 'remove': {
        const g = uuid(b.groupId)
        await owner(g)
        const target = ok(await admin.from('study_group_members').select('user_id').eq('id', uuid(b.memberId)).eq('group_id', g).maybeSingle())
        if (!target || target.user_id === user.id) throw new Refuse('bad_request')
        ok(await admin.rpc('group_part', { p_user: target.user_id, p_group: g, p_keep_notes: false }))
        // The old link would let them straight back in.
        ok(await admin.from('study_groups').update({ invite_code: newCode() }).eq('id', g))
        return done()
      }
      case 'reset_link': {
        const g = uuid(b.groupId)
        await owner(g)
        ok(await admin.from('study_groups').update({ invite_code: newCode() }).eq('id', g))
        return done()
      }
      case 'rename': {
        const g = uuid(b.groupId), name = text(b.name, GROUP_NAME_MAX)
        await owner(g)
        if (!name) throw new Refuse('bad_request')
        ok(await admin.from('study_groups').update({ name }).eq('id', g))
        return done()
      }
      case 'set_name': {
        const m = await membership(admin, uuid(b.groupId), user.id)
        ok(await admin.from('study_group_members').update({ shown_name: shown() }).eq('id', m.id))
        return done()
      }
      case 'rename_lecture': {
        const { lecture, member } = await lectureFor(admin, uuid(b.lectureId), user.id)
        const title = text(b.title, 200)
        if (!title) throw new Refuse('bad_request')
        const mine = ok(await admin.from('group_contributions').select('id').eq('lecture_id', lecture.id).eq('user_id', user.id).maybeSingle())
        if (!mine && member.role !== 'owner') throw new Refuse('not_owner', 403)
        ok(await admin.from('group_lectures').update({ title }).eq('id', lecture.id))
        return done()
      }
      // What would be shared, and which of the group's lectures it belongs to.
      case 'preview': {
        const g = uuid(b.groupId)
        const m = await membership(admin, g, user.id)
        const s = await ownNotes(admin, supabase, uuid(b.sessionId), user.id)
        const lectures = ok(await admin.from('group_lectures').select('id, title, held_at, timed, group_contributions(user_id, session_id, sections)').eq('group_id', g).is('hidden_at', null).order('held_at', { ascending: false }).limit(60)) ?? []
        let best: { id: string; score: number } | null = null
        let already: string | null = null
        for (const l of lectures) {
          const cs = l.group_contributions as { user_id: string; session_id: string | null; sections: NotesSection[] }[]
          if (cs.some(c => c.session_id === s.id)) already = l.id
          const others = cs.filter(c => c.user_id !== user.id)
          if (!others.length) continue
          const timed = l.timed && s.timed
          if (timed && Math.abs(Date.parse(l.held_at) - Date.parse(s.heldAt)) > SAME_START_MS) continue
          const score = Math.max(...others.map(c => wordOverlap(c.sections, s.sections)))
          if (score >= (timed ? SAME_WORDS_TIMED : SAME_WORDS_UNTIMED) && (!best || score > best.score)) best = { id: l.id, score }
        }
        return done({
          version: versionOf(s), agreed: !!m.agreed_at, sections: s.sections, reminders: s.reminders, words: s.words.length, title: s.title,
          suggested: already ?? best?.id ?? null, already: !!already,
          lectures: lectures.map(l => ({ id: l.id, title: l.title, heldAt: l.held_at })),
        })
      }
      case 'contribute':
      case 'type': {
        await limit('add', 40)
        const g = uuid(b.groupId)
        const m = await membership(admin, g, user.id)
        if (!m.agreed_at && b.agree !== true) throw new Refuse('agree_first', 409)
        const lectureId = b.lectureId ? uuid(b.lectureId) : null
        let sections: NotesSection[], title: string, heldAt: string
        let remind: string[] = [], words: ClassWord[] = [], timed = false, sessionId: string | null = null
        if (action === 'contribute') {
          const s = await ownNotes(admin, supabase, uuid(b.sessionId), user.id)
          const hide = new Set(Array.isArray(b.hide) ? b.hide.map(String) : [])
          // Hidden lines are named by position, so the notes must still be the
          // ones that were on screen: otherwise a line hidden here could be shared.
          if ((hide.size || b.version) && b.version !== versionOf(s)) throw new Refuse('notes_changed', 409)
          sections = s.sections.map((x, i) => ({ heading: x.heading, points: x.points.filter((_, j) => !hide.has(`${i}.${j}`)) })).filter(x => x.points.length)
          remind = s.reminders.filter((_, i) => !hide.has(`r.${i}`))
          // The same notes must not come back after a take-down as a new lecture.
          const down = ok(await admin.from('group_contributions').select('id, group_lectures!inner(group_id, hidden_at)').eq('session_id', s.id).eq('group_lectures.group_id', g).not('group_lectures.hidden_at', 'is', null).limit(1)) ?? []
          if (down.length) throw new Refuse('removed', 410)
          words = s.words; title = s.title; heldAt = s.heldAt; timed = s.timed; sessionId = s.id
        } else {
          sections = parseTyped(String(b.text ?? ''))
          title = text(b.title, 200) || 'Lecture'
          const day = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date)) ? Date.parse(`${b.date}T12:00:00Z`) : NaN
          heldAt = new Date(Number.isNaN(day) ? Date.now() : Math.min(day, Date.now())).toISOString()
        }
        if (!sections.length) throw new Refuse('nothing_left')
        if (lectureId && (await lectureFor(admin, lectureId, user.id)).lecture.group_id !== g) throw new Refuse('not_found', 404)
        if (!m.agreed_at) ok(await admin.from('study_group_members').update({ agreed_at: new Date().toISOString() }).eq('id', m.id))
        const id = ok(await admin.rpc('group_add_notes', {
          p_user: user.id, p_group: g, p_lecture: lectureId, p_title: title, p_held: heldAt, p_timed: timed,
          p_session: sessionId, p_sections: sections, p_reminders: remind, p_words: words,
        }))
        if (!id) throw new Refuse('not_found', 404)
        await markAnswered(admin, { group: g, user: user.id, lecture: id as string, title, heldAt, requestId: b.requestId ? uuid(b.requestId) : null })
        await captureServer(user.id, 'group_notes_added', { typed: action === 'type', joined_existing: !!lectureId, sections: sections.length })
        return done({ id })
      }
      case 'withdraw': {
        const { lecture } = await lectureFor(admin, uuid(b.lectureId), user.id, true)
        // Points they added under someone's question are their notes too.
        const asked = (await asking(admin.from('group_requests').select('id').eq('lecture_id', lecture.id))) ?? []
        if (asked.length) ok(await admin.from('group_request_points').delete().in('request_id', asked.map(r => r.id)).eq('user_id', user.id))
        ok(await admin.from('group_contributions').delete().eq('lecture_id', lecture.id).eq('user_id', user.id))
        await captureServer(user.id, 'group_notes_withdrawn', {})
        return done()
      }
      // "Did anyone get this lecture?"
      case 'ask_lecture': {
        await limit('ask', 20)
        const g = uuid(b.groupId)
        await membership(admin, g, user.id)
        const title = text(b.title, 200), held = String(b.date)
        const at = /^\d{4}-\d{2}-\d{2}$/.test(held) ? Date.parse(`${held}T12:00:00Z`) : NaN
        if (!title || !(at < Date.now() + DAY && at > Date.now() - 400 * DAY)) throw new Refuse('bad_request')
        const id = ok(await admin.rpc('group_ask', { p_user: user.id, p_group: g, p_title: title, p_held: held, p_lecture: null, p_refs: [] }))
        if (!id) throw new Refuse('asks_full', 409)
        await captureServer(user.id, 'group_asked', { kind: 'lecture' })
        return done({ id })
      }
      // "Can anyone add more on this?" Asked twice about one part, it is one question.
      case 'ask_more': {
        await limit('ask', 20)
        const { lecture } = await lectureFor(admin, uuid(b.lectureId), user.id)
        const rows = ok(await admin.from('group_contributions').select('id, sections').eq('lecture_id', lecture.id).order('created_at').order('id')) ?? []
        const { refs } = sheetOf(rows as Contributed[], lecture.grouping)
        const at = refs.findIndex(r => r.includes(String(b.key)))
        if (at === -1) throw new Refuse('not_found', 404)
        const before = ok(await admin.from('group_requests').select('id, refs').eq('lecture_id', lecture.id)) ?? []
        const same = before.find(r => placeAsk(refs, r.refs as string[]) === at)
        if (same) return done({ id: same.id })
        const id = ok(await admin.rpc('group_ask', { p_user: user.id, p_group: lecture.group_id, p_title: null, p_held: null, p_lecture: lecture.id, p_refs: refs[at].slice(0, 300) }))
        if (!id) throw new Refuse('asks_full', 409)
        await captureServer(user.id, 'group_asked', { kind: 'more' })
        return done({ id })
      }
      case 'add_point': {
        await limit('point', 40)
        const { request, member } = await requestFor(admin, uuid(b.requestId), user.id)
        if (!member.agreed_at && b.agree !== true) throw new Refuse('agree_first', 409)
        const body = text(b.text, POINT_MAX)
        if (request.kind !== 'more' || body.length < 3) throw new Refuse('bad_request')
        if (!member.agreed_at) ok(await admin.from('study_group_members').update({ agreed_at: new Date().toISOString() }).eq('id', member.id))
        const id = ok(await admin.rpc('group_answer', { p_user: user.id, p_request: request.id, p_body: body }))
        if (!id) throw new Refuse('asks_full', 409)
        await captureServer(user.id, 'group_ask_answered', { kind: 'more' })
        return done({ id })
      }
      case 'remove_point': {
        const p = ok(await admin.from('group_request_points').select('id, user_id, request_id').eq('id', uuid(b.pointId)).maybeSingle())
        if (!p) throw new Refuse('not_found', 404)
        const { member } = await requestFor(admin, p.request_id as string, user.id, true)
        if (p.user_id !== user.id && member.role !== 'owner') throw new Refuse('not_owner', 403)
        ok(await admin.from('group_request_points').delete().eq('id', p.id))
        return done()
      }
      case 'remove_ask': {
        const { request, member } = await requestFor(admin, uuid(b.requestId), user.id)
        if (member.role !== 'owner') {
          if (request.user_id !== user.id) throw new Refuse('not_owner', 403)
          const others = ok(await admin.from('group_request_points').select('id').eq('request_id', request.id).neq('user_id', user.id).limit(1)) ?? []
          if (others.length) throw new Refuse('has_answers', 409)
        }
        ok(await admin.from('group_requests').delete().eq('id', request.id))
        return done()
      }
      // The notes that arrived were for another lecture that day.
      case 'not_this': {
        const { request } = await requestFor(admin, uuid(b.requestId), user.id)
        if (request.user_id !== user.id) throw new Refuse('not_owner', 403)
        ok(await admin.from('group_requests').update({ answered_by: null, answered_at: null, not_lecture: request.answered_by }).eq('id', request.id))
        return done()
      }
      case 'report': {
        await limit('report', 10)
        const g = uuid(b.groupId)
        await membership(admin, g, user.id, true)
        const reason = String(b.reason ?? '').trim().slice(0, 1000)
        if (!reason) throw new Refuse('bad_request')
        const group = ok(await admin.from('study_groups').select('name').eq('id', g).single())
        const lecture = b.lectureId ? (await lectureFor(admin, uuid(b.lectureId), user.id, true)).lecture : null
        if (lecture && lecture.group_id !== g) throw new Refuse('not_found', 404)
        const id = await fileReport(admin, {
          reason, groupId: g, lectureId: (lecture?.id as string | undefined) ?? null, reporterId: user.id,
          about: lecture ? `Class notes: ${lecture.title}, in the group ${group!.name}` : `Group: ${group!.name}`,
        })
        if (!id) throw new Refuse('failed', 500)
        return done()
      }
      default: throw new Refuse('bad_request')
    }
  } catch (e) { return refused(e) }
}
