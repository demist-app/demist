'use client'

// Small shared pieces for the study group screens, so they read as one place.
import { useEffect, useRef } from 'react'

export const card = 'dark:bg-white/[0.03] bg-white border dark:border-white/[0.06] border-black/[0.12] rounded-2xl'
export const primary = 'px-5 py-3 rounded-2xl bg-brand-600 hover:brightness-110 text-white text-[14px] font-semibold active:scale-[0.97] transition-[filter,transform] duration-150 disabled:opacity-50 disabled:pointer-events-none'
export const quiet = 'px-4 py-2.5 rounded-2xl border dark:border-white/[0.1] border-black/[0.14] text-[14px] font-medium dark:text-gray-200 text-gray-800 dark:hover:bg-white/[0.05] hover:bg-black/[0.03] transition-colors disabled:opacity-50'
export const link = 'text-[13px] font-medium text-brand-700 dark:text-brand-300 hover:opacity-80 transition-opacity px-1 py-1'
export const input = 'w-full px-4 py-3 rounded-2xl text-[15px] dark:bg-white/[0.05] bg-white border dark:border-white/[0.12] border-black/[0.18] dark:text-white text-gray-900 placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-brand-500/50'
export const label = 'text-[11px] font-bold tracking-[0.15em] uppercase dark:text-gray-400 text-gray-600'

export const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })

export function Problem({ children, retry }: { children: React.ReactNode; retry?: () => void }) {
  return (
    <div className="py-14 text-center" role="alert">
      <p className="text-[15px] dark:text-white/80 text-gray-800 mb-4">{children}</p>
      {retry && <button onClick={retry} className={quiet}>Try again</button>}
    </div>
  )
}

export function Waiting() {
  return (
    <div className="animate-pulse space-y-3" aria-label="Loading">
      <div className="h-8 w-56 dark:bg-white/[0.07] bg-[#ECE8F4] rounded-xl" />
      {[0, 1, 2].map(i => <div key={i} className="h-20 rounded-2xl dark:bg-white/[0.04] bg-white" />)}
    </div>
  )
}

/** The browser's own dialog: focus stays inside, Escape closes, focus returns. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); return () => d?.close() }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={e => { e.preventDefault(); onClose() }}
      onClick={e => { if (e.target === ref.current) onClose() }}
      className="m-auto w-[calc(100%-2rem)] max-w-[560px] max-h-[85dvh] rounded-3xl p-0 dark:bg-[#1B1329] bg-[#F8F6FB] dark:text-white text-gray-900 border dark:border-white/[0.1] border-black/[0.1] backdrop:bg-black/50"
    >
      <div className="px-5 sm:px-7 py-6">
        <div className="flex items-start justify-between gap-4 mb-4">
          <h2 className="text-[20px] font-bold tracking-tight">{title}</h2>
          <button onClick={onClose} className={link}>Close</button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
