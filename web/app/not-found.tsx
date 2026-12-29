import Link from 'next/link'

export default function NotFound() {
  return (
    <main className="min-h-dvh dark:bg-[#110B1C] bg-[#F3F0F8] dark:text-white text-gray-900 flex flex-col items-center justify-center px-6 text-center gap-4">
      <p className="text-[48px] font-bold dark:text-white/40 text-gray-500">404</p>
      <h1 className="text-[22px] font-bold">Page not found</h1>
      <p className="dark:text-white/60 text-gray-600 text-[15px]">This page doesn&apos;t exist or has been moved.</p>
      <Link href="/" className="mt-4 text-[14px] text-brand-700 dark:text-brand-400 hover:text-brand-800 dark:hover:text-brand-300 transition-colors">
        ← Back to Demist
      </Link>
    </main>
  )
}
