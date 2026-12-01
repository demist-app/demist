'use client'

// Lets a page hold back the corner "Get Demist for Windows" prompt
// (components/InstallPrompt.tsx) while it shows something the prompt would
// cover. The dashboard's first-run guide sits exactly where the fixed prompt
// lands on a laptop screen (QA 2026-11-30, issue 004), and a first visit
// already shows the Windows app dialog when the student presses record.
import { useEffect, useSyncExternalStore } from 'react'

let holds = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(l => l())

export function useHoldInstallPrompt(active: boolean) {
  useEffect(() => {
    if (!active) return
    holds++
    emit()
    return () => { holds--; emit() }
  }, [active])
}

export function useInstallPromptHeld(): boolean {
  return useSyncExternalStore(
    cb => { listeners.add(cb); return () => { listeners.delete(cb) } },
    () => holds > 0,
    () => false,
  )
}
