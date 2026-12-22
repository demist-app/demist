// When to ask "Is your lecture in English?" (components/LectureLanguageDialog.tsx)
// and how the browser knows not to send that student straight back to the app.

const ENGLISH_KEY = 'demist_lectures_in_english'
const BROWSER_KEY = 'demist_record_in_browser'

export const BROWSER_RECORD_URL = 'https://www.demist.app/dashboard?record=browser'

const read = (key: string) => { try { return localStorage.getItem(key) === '1' } catch { return false } }
const write = (key: string) => { try { localStorage.setItem(key, '1') } catch { /* asked again next time */ } }

/** The app is English only. Ask anyone whose computer is in another language,
 *  until they say their lectures are in English. "No" is never remembered: the
 *  next lecture may be an English one, and the warning is the point. */
export function shouldAskLectureLanguage(language: string | undefined): boolean {
  if (!language || /^en\b/i.test(language)) return false
  return !read(ENGLISH_KEY)
}
export const rememberEnglishLectures = () => write(ENGLISH_KEY)

/** Set by BROWSER_RECORD_URL. The browser's record button normally offers the
 *  Windows app, which is the wrong advice for this student. */
export function rememberBrowserRecording(search: string): boolean {
  if (new URLSearchParams(search).get('record') !== 'browser') return false
  write(BROWSER_KEY)
  return true
}
export const prefersBrowserRecording = () => read(BROWSER_KEY)
