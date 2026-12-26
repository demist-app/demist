// The phone half of lib/shared/noteEdits.ts, as web/lib/useNoteEdits.ts: the
// database, this phone's copy of unsaved typing, and leaving the app.
import { useEffect, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { supabase } from './supabase'
import { reportWriteFailure } from './analytics'
import { noteEditStore, type EditState, type NoteEditStore } from './shared/noteEdits'
import { noteEditBackend } from './shared/noteEditsDb'

// Kept while the app runs, so leaving the lecture while a save is on its way
// does not lose track of it.
const stores = new Map<string, NoteEditStore>()
function storeFor(sessionId: string): NoteEditStore {
  const have = stores.get(sessionId)
  if (have) return have
  const key = `demist_note_draft:${sessionId}`
  // The store wants its draft at once; the phone's storage takes a moment. So
  // the draft is read before the store first loads, and held here after that.
  let draft: string | null = null, fetched = false
  const inner = noteEditStore(noteEditBackend(supabase, sessionId, (op, e) => reportWriteFailure(`note_edits.${op}`, e)), {
    get: () => draft,
    set: v => { draft = v; AsyncStorage.setItem(key, v).catch(() => {}); return true },
    clear: () => { draft = null; AsyncStorage.removeItem(key).catch(() => {}) },
  })
  const s: NoteEditStore = {
    ...inner,
    load: async () => {
      if (!fetched) { try { draft = await AsyncStorage.getItem(key) } catch { /* nothing was kept */ } fetched = true }
      return inner.load()
    },
  }
  stores.set(sessionId, s)
  return s
}

export function useNoteEdits(sessionId: string): { state: EditState; store: NoteEditStore } {
  const store = storeFor(sessionId)
  const state = useSyncExternalStore(store.subscribe, store.state)
  useEffect(() => {
    if (store.state().phase === 'ready') void store.refresh(); else void store.load()
    const sub = AppState.addEventListener('change', a => { if (a === 'active') void store.refresh(); else void store.flush() })
    return () => { sub.remove(); void store.flush() }
  }, [store])
  return { state, store }
}
