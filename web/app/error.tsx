'use client'

// Inside the root layout, so it follows the chosen theme like every page.
import { useEffect } from 'react'

export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error) }, [error])

  return (
    <main className="min-h-dvh dark:bg-[#110B1C] bg-[#F3F0F8] flex items-center justify-center p-6 text-center">
      <div className="max-w-sm">
        <h1 className="text-[20px] font-bold dark:text-white text-gray-900 mb-2">Something went wrong</h1>
        <p className="text-[15px] dark:text-white/60 text-gray-600 mb-8">An unexpected error occurred. Refresh the page to continue.</p>
        <button onClick={reset} className="px-6 py-3 rounded-2xl text-white text-[14px] font-semibold" style={{ background: 'var(--accent-solid)' }}>
          Try again
        </button>
      </div>
    </main>
  )
}
