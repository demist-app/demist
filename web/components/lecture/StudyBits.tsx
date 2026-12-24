'use client'

// Pieces the study tools share: what went wrong, where the text goes, and that
// something is being made.
import { useEffect, useState } from 'react'
import { PaywallModal } from '@/components/PaywallModal'
import { quiet } from '@/components/GroupUi'
import { toldAboutServer, type Trouble } from '@/lib/studyTools'

export const small = 'text-[13px] leading-relaxed dark:text-white/65 text-gray-600'
export const body = 'text-[calc(0.9375rem*var(--df-scale))] leading-relaxed dark:text-white/85 text-gray-800'

export function TroubleNote({ trouble, source, retry }: { trouble: Trouble | null; source: string; retry?: () => void }) {
  const [paywall, setPaywall] = useState(false)
  if (!trouble) return null
  return (
    <div role="alert" className="mt-3 rounded-2xl border dark:border-white/[0.1] border-black/[0.12] px-4 py-3">
      <p className="text-[14px] leading-relaxed dark:text-white/85 text-gray-800">{trouble.text}</p>
      {trouble.pro ? <button type="button" onClick={() => setPaywall(true)} className={`${quiet} mt-2.5`}>See Pro</button>
        : retry && trouble.reason !== 'daily_limit' && <button type="button" onClick={retry} className={`${quiet} mt-2.5`}>Try again</button>}
      {paywall && <PaywallModal source={source} onClose={() => setPaywall(false)} />}
    </div>
  )
}

/** Whether to say, before anything is sent, that it goes to our server. Once is enough. */
export function useTold(): [boolean, () => void] {
  const [told, setTold] = useState(true)
  useEffect(() => setTold(toldAboutServer()), [])
  return [told, () => setTold(true)]
}

/** Something that takes a few seconds. Always in the page, so it is read out when it changes. */
export function Making({ text }: { text: string }) {
  return <p aria-live="polite" className={text ? `${small} mt-3` : 'sr-only'}>{text}</p>
}
