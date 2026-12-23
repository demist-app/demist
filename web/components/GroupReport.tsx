'use client'

import { useState } from 'react'
import { groupAction, groupError } from '@/lib/groups'
import { input, primary, Sheet } from '@/components/GroupUi'

export function Report({ groupId, lectureId, onClose }: { groupId: string; lectureId?: string; onClose: () => void }) {
  const [reason, setReason] = useState('')
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | string>('idle')
  return (
    <Sheet title="Report a problem" onClose={onClose}>
      {state === 'sent' ? <p className="text-[15px] leading-relaxed">Thank you. A person at Demist will read this. Nobody in the group is told that you reported it.</p> : (
        <form onSubmit={async e => { e.preventDefault(); setState('busy'); const { error } = await groupAction('report', { groupId, lectureId, reason }); setState(error ? groupError(error) : 'sent') }} className="space-y-4">
          <p className="text-[15px] leading-relaxed dark:text-white/75 text-gray-700">Tell us about anything unkind, unsafe, or that should not be shared, such as a lecturer&rsquo;s material they want removed.</p>
          <textarea autoFocus value={reason} onChange={e => setReason(e.target.value)} maxLength={1000} rows={5} aria-label="What is wrong" className={input} />
          {!['idle', 'busy'].includes(state) && <p role="alert" className="text-[14px] text-red-700 dark:text-red-300">{state}</p>}
          <button disabled={state === 'busy' || !reason.trim()} className={`${primary} w-full`}>{state === 'busy' ? 'Sending…' : 'Send report'}</button>
        </form>
      )}
    </Sheet>
  )
}
