'use client'

// The browser half of lib/noteEdits.ts: the database, this device's copy of
// unsaved typing, and the moments a page is about to go away.
import { useEffect, useSyncExternalStore } from 'react'
import { createClient } from '@/lib/supabase'
import { reportWriteFailure } from '@/lib/analytics'
import { noteEditStore, type EditState, type NoteEditStore } from '@/lib/noteEdits'
import { noteEditBackend } from '@/lib/noteEditsDb'

// Kept for the life of the page, so moving to another tab of the lecture
// while a save is on its way does not lose track of it.
const stores = new Map<string, NoteEditStore>()
function storeFor(sessionId: string): NoteEditStore {
  let s = stores.get(sessionId)
  if (!s) {
    const key = `demist_note_draft:${sessionId}`
    s = noteEditStore(noteEditBackend(createClient(), sessionId, (op, e) => reportWriteFailure(`note_edits.${op}`, e)), {
      get: () => { try { return localStorage.getItem(key) } catch { return null } },
      set: v => { try { localStorage.setItem(key, v); return true } catch { return false } },
      clear: () => { try { localStorage.removeItem(key) } catch { /* nothing was kept */ } },
    })
    stores.set(sessionId, s)
  }
  return s
}

const OFF: EditState = { phase: 'ready', sections: null, status: 'idle', theirs: null, kept: false, version: 0 }
const nothing = () => () => {}

/** Does nothing at all, and asks for nothing, while the switch is off. */
export function useNoteEdits(sessionId: string, on: boolean): { state: EditState; store: NoteEditStore | null } {
  const store = on ? storeFor(sessionId) : null
  const state = useSyncExternalStore(store?.subscribe ?? nothing, store?.state ?? (() => OFF), () => OFF)
  useEffect(() => {
    if (!store) return
    if (store.state().phase === 'ready') void store.refresh(); else void store.load()
    const seen = () => { if (document.visibilityState === 'hidden') void store.flush(); else void store.refresh() }
    const back = () => { void store.flush() }
    const leaving = (e: BeforeUnloadEvent) => {
      const s = store.state()
      // Only when the typing is held nowhere else. In the Windows app this
      // would stop the window closing without saying why.
      if (!s.kept && s.status !== 'idle' && s.status !== 'saved' && !window.demistNative) e.preventDefault()
    }
    document.addEventListener('visibilitychange', seen)
    window.addEventListener('pagehide', back)
    window.addEventListener('online', back)
    window.addEventListener('beforeunload', leaving)
    return () => {
      document.removeEventListener('visibilitychange', seen)
      window.removeEventListener('pagehide', back)
      window.removeEventListener('online', back)
      window.removeEventListener('beforeunload', leaving)
      void store.flush()
    }
  }, [store])
  return { state, store }
}
