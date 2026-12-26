'use client'

// Asked once, in the Windows app, before the first study tool sends anything
// (lib/serverAgreement.ts).
import { useSyncExternalStore } from 'react'
import { capture } from '@/lib/analytics'
import { agreementOpen, answerAgreement, subscribeAgreement } from '@/lib/serverAgreement'
import { primary, quiet, Sheet } from '@/components/GroupUi'

export function ServerAgreement() {
  const open = useSyncExternalStore(subscribeAgreement, agreementOpen, () => false)
  if (!open) return null
  const answer = (yes: boolean) => { capture('study_tools_agreement', { yes }); answerAgreement(yes) }
  return (
    <Sheet title="This one uses our server" onClose={() => answer(false)}>
      <div className="text-[15px] leading-relaxed space-y-3 dark:text-white/85 text-gray-800">
        <p>Recording, words and notes are all done on this computer. The study tools need more than it can do, so they work differently.</p>
        <p>When you press one, the text it needs from your lecture, such as its transcript or its notes, is sent to our server and to OpenAI, which writes the answer. The sound of your lecture is never sent.</p>
        <p>Nothing is sent unless you press a tool. We only ask this once.</p>
      </div>
      <div className="flex flex-wrap gap-3 mt-6">
        <button type="button" onClick={() => answer(true)} className={primary}>Use the study tools</button>
        <button type="button" onClick={() => answer(false)} className={quiet}>Not now</button>
      </div>
    </Sheet>
  )
}
