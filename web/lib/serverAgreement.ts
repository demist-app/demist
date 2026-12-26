// The Windows app keeps lectures on the computer. The study tools cannot: they
// need our server's model. So there, the first press of any of them asks,
// before anything is sent, and the answer is remembered on this computer.
// The question itself is components/ServerAgreement.tsx. On the website, where
// transcripts already go to the server, nothing is asked.
import { isElectronNative } from '@/lib/electronNative'

const KEY = 'demist_study_tools_agreed'
let waiting: ((yes: boolean) => void)[] = []
const subs = new Set<() => void>()
const tell = () => subs.forEach(f => f())

export const agreementOpen = () => waiting.length > 0
export function subscribeAgreement(fn: () => void) { subs.add(fn); return () => { subs.delete(fn) } }

export function agreed(): boolean { try { return localStorage.getItem(KEY) === '1' } catch { return false } }

/** True when the text may be sent. In the Windows app it waits for the student the first time. */
export function mayUseServer(): Promise<boolean> {
  if (!isElectronNative() || agreed()) return Promise.resolve(true)
  return new Promise(resolve => { waiting.push(resolve); tell() })
}

export function answerAgreement(yes: boolean): void {
  if (yes) try { localStorage.setItem(KEY, '1') } catch { /* asked again next time */ }
  const all = waiting
  waiting = []
  tell(); all.forEach(f => f(yes))
}
