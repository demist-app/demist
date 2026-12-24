// Someone pressed "Save a copy" before they had an account. The link is kept
// through sign-up and the first questions, then used once
// (components/CopyReturn.tsx), like a study group invite (lib/groups.ts).
const PENDING = 'demist_pending_copy'   // waiting for an account
const NOW = 'demist_copy_now'           // this tab is on its way back to finish
const ID = /^[A-Za-z0-9_-]{16,40}$/

export function rememberCopy(shareId: string) { try { localStorage.setItem(PENDING, shareId) } catch {} }

/** For the return trip: the link to go back to, moved so it can only happen once. */
export function takePendingCopy(): string | null {
  try {
    const id = localStorage.getItem(PENDING)
    localStorage.removeItem(PENDING)
    if (!id || !ID.test(id)) return null
    sessionStorage.setItem(NOW, id)
    return id
  } catch { return null }
}

/** On the notes page: did this person ask to save these before signing up? True once. */
export function finishCopy(shareId: string): boolean {
  try {
    const mine = localStorage.getItem(PENDING) === shareId || sessionStorage.getItem(NOW) === shareId
    if (mine) { localStorage.removeItem(PENDING); sessionStorage.removeItem(NOW) }
    return mine
  } catch { return false }
}

export const COPY_ERRORS: Record<string, string> = {
  not_found: 'These notes are no longer shared, so they could not be saved.',
  rate_limited: 'That is a lot of copies in a short time. Try again in a little while.',
  not_open: 'Saving a copy is not open to everyone yet.',
  offline: 'You seem to be offline. Check your connection and try again.',
}
export const copyError = (code: string) => COPY_ERRORS[code] ?? 'The copy could not be saved. Try again.'
