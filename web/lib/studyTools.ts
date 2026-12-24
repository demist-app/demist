// The study tools that need our server's model: asking a lecture a question,
// a quiz, shorter and translated notes, one point explained again, and a
// module's exam sheet. This file is the calls, the shapes and the words for
// when something goes wrong. The work, the limits and every check on the
// answers are in backend/supabase/functions/study-tools.
//
// None of it exists in the Windows app, where lecture text stays on the
// computer (lib/useStudyTool.ts).
import { createClient } from '@/lib/supabase'
import { capture } from '@/lib/analytics'

export type StudyAction = 'ask' | 'quiz' | 'length' | 'translate' | 'simpler' | 'exam_sheet'

// Copy of PER_DAY in the edge function, which decides. Change both together:
// scripts/test-study-tools.ts fails if they differ.
export const PER_DAY: Record<StudyAction, { free: number; pro: number }> = {
  ask: { free: 5, pro: 50 },
  quiz: { free: 3, pro: 20 },
  length: { free: 6, pro: 40 },
  translate: { free: 3, pro: 20 },
  simpler: { free: 10, pro: 60 },
  exam_sheet: { free: 2, pro: 10 },
}
export const MAX_QUESTION = 500

// The languages the app already translates into (profiles.translate_to).
export const NOTE_LANGUAGES: Record<string, { name: string; own: string; rtl?: true }> = {
  ar: { name: 'Arabic', own: 'العربية', rtl: true },
  es: { name: 'Spanish', own: 'Español' },
  fr: { name: 'French', own: 'Français' },
  hi: { name: 'Hindi', own: 'हिन्दी' },
  zh: { name: 'Mandarin', own: '中文' },
}

// ── What is saved in study_items.body ───────────────────────────────────────

export interface AnswerBody {
  v: 1; question: string
  // quotes_only: the answer had a figure nobody said, so only the lecturer's
  // words are shown. unsure: an answer no quote bore out, so it is not shown.
  // not_ours: asked to write an essay (never saved).
  status: 'answered' | 'partly' | 'quotes_only' | 'unsure' | 'not_covered' | 'not_ours'
  answer: string; missing: string; quotes: string[]
  cut: boolean        // the lecture was too long to read to the end
}
// set: which "Make new questions" they came from.
export interface QuestionBody { v: 1; set: string; point: string; heading: string; question: string; right: string; wrong: string[] }
export interface CardBody { v: 1; set: string; point: string; heading: string; front: string; back: string }
export interface ItemStats { seen?: number; right?: number; last?: 'right' | 'wrong' }
export interface Item<B> { id: string; body: B; stats: ItemStats; created_at: string }

export interface Pair { original: string; text: string | null }
export interface TranslatedSection { heading: Pair; points: Pair[] }
export interface SheetLine { text: string; from: number[] }
export interface ExamSheet {
  v: 1; module: string; from: string
  lectures: { id: string; name: string; date: string }[]
  more?: number       // older lectures left out of a very long module
  topics: { title: string; lines: SheetLine[] }[]
  definitions: { term: string; text: string; from: number[] }[]
  facts: SheetLine[]
  exam: SheetLine[]
}

const DAY_MS = 86_400_000
/**
 * The sheet as this account may see it. One made on Pro can hold lectures that
 * free keeps closed, so a line is shown only if every lecture it names is open.
 */
export function visibleSheet(sheet: ExamSheet, historyDays: number | null, now = Date.now()): { sheet: ExamSheet; hidden: number } {
  const open = sheet.lectures.map(l => historyDays === null || Date.parse(l.date) >= now - historyDays * DAY_MS)
  const ok = (l: { from: number[] }) => l.from.every(i => open[i])
  return {
    hidden: open.filter(o => !o).length,
    sheet: {
      ...sheet,
      topics: sheet.topics.map(t => ({ ...t, lines: t.lines.filter(ok) })).filter(t => t.lines.length),
      definitions: sheet.definitions.filter(ok), facts: sheet.facts.filter(ok), exam: sheet.exam.filter(ok),
    },
  }
}

const shortDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
/** What to call each lecture on the sheet. Many are only named after the module, so those go by date. */
export function lectureLabels(sheet: Pick<ExamSheet, 'module' | 'lectures'>): string[] {
  const count = new Map<string, number>()
  for (const l of sheet.lectures) count.set(moduleKey(l.name), (count.get(moduleKey(l.name)) ?? 0) + 1)
  return sheet.lectures.map(l => {
    const k = moduleKey(l.name)
    return !k || k === moduleKey(sheet.module) || k === 'lecture' ? shortDay(l.date) : (count.get(k) ?? 0) > 1 ? `${l.name}, ${shortDay(l.date)}` : l.name
  })
}
export function sheetAsText(sheet: ExamSheet): string {
  const names = lectureLabels(sheet)
  const row = (l: SheetLine) => `- ${l.text} (${l.from.map(i => names[i]).join('; ')})`
  const part = (title: string, lines: string[]) => (lines.length ? [title, ...lines, ''] : [])
  return [
    `${sheet.module}: exam sheet`, '',
    ...part('What the lecturer said about the exam, in their own words', sheet.exam.map(row)),
    ...sheet.topics.flatMap(t => part(t.title, t.lines.map(row))),
    ...part('Definitions', sheet.definitions.map(d => row({ text: `${d.term}: ${d.text}`, from: d.from }))),
    ...part('Dates, names and figures', sheet.facts.map(row)),
    'Made automatically from your notes. It may miss things, so check it against your lectures.',
  ].join('\n')
}

/** The one way a module's name is compared, here and on the server. */
export const moduleKey = (s: string | null | undefined) => (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase()

export function shuffled<T>(list: T[]): T[] {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

// ── Calling the server ──────────────────────────────────────────────────────

export interface Trouble { reason: string; text: string; pro: boolean }   // pro: Pro would lift this

const WHAT: Record<StudyAction, [one: string, many: string]> = {
  ask: ['question', 'questions'], quiz: ['set of questions', 'sets of questions'], length: ['shorter version', 'shorter versions'],
  translate: ['translation', 'translations'], simpler: ['explanation', 'explanations'], exam_sheet: ['exam sheet', 'exam sheets'],
}

export function trouble(action: StudyAction, reason: string, onPro = false): Trouble {
  const { free, pro } = PER_DAY[action], many = WHAT[action][1]
  const t = (text: string, offer = false): Trouble => ({ reason, text, pro: offer })
  switch (reason) {
    case 'daily_limit': return onPro
      ? t(`That is all ${pro} ${many} for today. You can make more tomorrow.`)
      : t(`You have used today’s ${free} free ${many}. You get ${free} more tomorrow, or Pro gives you ${pro} a day.`, true)
    case 'locked': return t('This lecture is older than your free plan opens. Nothing has been deleted, and Pro opens every lecture.', true)
    case 'offline': return t('You seem to be offline. Try again when you are connected.')
    case 'rate_limited': return t('That is a lot in one go. Try again in a little while.')
    case 'busy': return t('Our server is busy. Try again in a minute.')
    case 'no_notes': return t('This needs the lecture’s notes. Make them first, on the Notes tab.')
    case 'no_transcript': return t('This lecture has no transcript to read.')
    case 'too_little': return t('There is not enough in these notes to make a fair quiz.')
    case 'already_short': return t('These notes are already short enough to read as they are.')
    case 'point_changed': return t('This note has just changed. Wait a moment for it to save, then try again.')
    case 'not_found': return t('This lecture is not here. It may have been deleted.')
    case 'signed_out': return t('You have been signed out. Sign in again to carry on.')
    default: return t('That did not work, and nothing was used up. Try again.')
  }
}

export type Result<T> = ({ ok: true } & T) | { ok: false; trouble: Trouble }

export async function studyTool<T>(action: StudyAction, body: Record<string, unknown>): Promise<Result<T>> {
  const started = Date.now()
  const fail = (reason: string, onPro?: boolean): Result<T> => {
    capture('study_tool_failed', { action, reason })
    return { ok: false, trouble: trouble(action, reason, onPro) }
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return fail('offline')
  try {
    const { data, error } = await createClient().functions.invoke('study-tools', { body: { action, ...body } })
    if (error) {
      const status = (error as { context?: { status?: number } }).context?.status
      return fail(status === 401 ? 'signed_out' : status === 429 ? 'rate_limited' : status === undefined ? 'offline' : 'failed')
    }
    if (!data?.ok) return fail(String(data?.reason ?? 'failed'), data?.pro === true)
    capture('study_tool_used', { action, already: data.already === true, seconds: Math.round((Date.now() - started) / 1000) })
    return data as Result<T>
  } catch {
    return fail('failed')
  }
}

// ── Saying where the text goes, before the first time ───────────────────────

const TOLD = 'demist_study_tools_told'
export function toldAboutServer(): boolean { try { return localStorage.getItem(TOLD) === '1' } catch { return false } }
export function markTold(): void { try { localStorage.setItem(TOLD, '1') } catch { /* told again next time */ } }
