// GENERATED from web/lib/classNow.ts by scripts/sync-shared.mjs. Do not edit here.
// Which class is on right now, kept in memory so the recorder can ask without
// waiting for anything. No imports, no network, no React: this is loaded with
// the recorder (lib/recordingSession.tsx), where nothing may delay a start.
// Home and the timetable page fill it; with the timetable switched off nobody
// does, and every answer here is null.

export interface ClassEntry {
  id: string
  uid: string
  title: string
  module: string | null
  location: string | null
  starts_at: string
  ends_at: string | null
}

const MIN = 60_000
// People press record while the lecturer is still setting up.
const EARLY = 15 * MIN
const NO_END = 60 * MIN
// A module picked by hand this long before a class is meant for that class.
const CHOICE = 60 * MIN

let classes: ClassEntry[] = []
let chosenAt = 0

export function setClasses(list: ClassEntry[]): void { classes = list }

/** The student picked the module by hand, so the timetable leaves it alone. */
export function noteSubjectChoice(now = Date.now()): void { chosenAt = now }

export const endOf = (c: Pick<ClassEntry, 'starts_at' | 'ends_at'>): number =>
  c.ends_at ? Date.parse(c.ends_at) : Date.parse(c.starts_at) + NO_END

export const moduleName = (c: Pick<ClassEntry, 'module' | 'title'>): string => (c.module || c.title).trim()

// What a calendar adds around a module's name: "PSYC10211/LEC/01 Memory" and
// "Memory (Lecture)" are both the module Memory.
export const ACTIVITY = String.raw`(?:lectures?|lec|seminars?|sem|tutorials?|tut|workshops?|wks|practicals?|prac|laborator(?:y|ies)|labs?)`
const CODE = /\b[a-z]{2,5}[ -]?\d{3,6}[a-z]?\b/g

function parts(name: string): { codes: string[]; words: string } {
  const s = name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  const codes = (s.match(CODE) ?? []).map(c => c.replace(/[ -]/g, ''))
  const words = s.replace(CODE, ' ')
    .replace(new RegExp(String.raw`(?<![\p{L}\p{N}])${ACTIVITY}(?![\p{L}])[\s/_.-]*(?:group\s*)?\d{0,2}(?![\p{L}\p{N}])`, 'gu'), ' ')
    .replace(/\bweek\s*\d+\b/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  return { codes, words }
}

/** Strict on purpose: "Psychology" is not "Cognitive Psychology". */
export function sameModule(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  if (a.trim().toLowerCase() === b.trim().toLowerCase()) return true
  const x = parts(a), y = parts(b)
  if (x.codes.length && y.codes.length) return x.codes.some(c => y.codes.includes(c))
  return x.words !== '' && x.words === y.words
}

/** From 15 minutes before a class to its end. Of two that touch, the one starting nearest to now. */
export function classAt(list: ClassEntry[], now: number): ClassEntry | null {
  let best: ClassEntry | null = null, bestGap = Infinity, tie = false
  for (const c of list) {
    const start = Date.parse(c.starts_at)
    if (!(now >= start - EARLY && now < endOf(c))) continue
    const gap = Math.abs(start - now)
    if (gap < bestGap) { best = c; bestGap = gap; tie = false }
    else if (gap === bestGap && best && !sameModule(moduleName(best), moduleName(c))) tie = true
  }
  // Two different classes at the same time: a guess would be wrong half the time.
  return tie ? null : best
}

/** The class whose module Home should show, or null when the student has already chosen. */
export function classToApply(now = Date.now(), list = classes, chosen = chosenAt): ClassEntry | null {
  const c = classAt(list, now)
  if (!c) return null
  return chosen > Date.parse(c.starts_at) - CHOICE ? null : c
}

/**
 * The name for a recording starting now, or null. Only when the module being
 * recorded IS that class's module: the module decides which permission to keep
 * a transcript applies, so it is only ever changed on screen, before the
 * permission question, and never here.
 */
export function recordingName(subject: string, now = Date.now()): string | null {
  try {
    const c = classAt(classes, now)
    return c && sameModule(subject, moduleName(c)) ? c.title.trim().slice(0, 80) || null : null   // as long as a name typed in History
  } catch { return null }
}
