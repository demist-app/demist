'use client'

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { capture } from '@/lib/analytics'
import { inviteLink } from '@/lib/invite'
import { qrPath } from '@/lib/qr'
import { chatMessage, lecturerEmail, LECTURER_SUBJECT, PLAIN_LINK, POSTER } from '@/lib/repPack'
import { card, input, primary, quiet } from '@/components/GroupUi'

export function RepPack() {
  const [invite, setInvite] = useState<string | null>(null)
  const [useInvite, setUseInvite] = useState(true)

  useEffect(() => {
    capture('rep_pack_viewed', {})
    void createClient().auth.getSession().then(async ({ data: { session } }) => { if (session) setInvite(await inviteLink()) })
  }, [])

  const mine = !!invite && useInvite
  const link = mine ? invite : PLAIN_LINK

  return (
    <div className="mt-8 space-y-6 print:m-0 print:space-y-0">
      {invite && (
        <label className={`${card} print:hidden flex items-start gap-3 px-5 py-4 cursor-pointer`}>
          <input type="checkbox" checked={useInvite} onChange={e => setUseInvite(e.target.checked)} className="mt-1 w-5 h-5 accent-brand-600" />
          <span className="text-[15px] leading-relaxed">
            Use my invite link
            <span className="block text-[14px] dark:text-gray-300 text-gray-700">New accounts get Pro free for 30 days. You get a month of Pro when someone who joined with it records a first lecture of 10 minutes or more, up to 12 times. The message says so.</span>
          </span>
        </label>
      )}
      <Words id="email" title="1. Ask your lecturer" note="Fill in the parts in square brackets." text={lecturerEmail()} subject={LECTURER_SUBJECT} />
      {/* A new link starts the message again, so an edited copy never keeps the old one. */}
      <Words key={link} id="chat" title="2. A message for the course chat" note="Send it once the lecturer has said yes." text={chatMessage(link, mine)} />
      <Poster link={link} invite={mine} />
    </div>
  )
}

function Words({ id, title, note, text, subject }: { id: 'email' | 'chat'; title: string; note: string; text: string; subject?: string }) {
  const [value, setValue] = useState(text)
  const [said, setSaid] = useState('')
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setSaid('Copied'); capture('rep_pack_copied', { what: id }) }
    catch { setSaid('Your browser would not copy it. Select the words and copy them yourself.') }
    setTimeout(() => setSaid(''), 4000)
  }
  return (
    <section className={`${card} print:hidden px-5 sm:px-6 py-5`} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-[19px] font-semibold">{title}</h2>
      <p className="text-[14px] dark:text-gray-300 text-gray-700 mt-1 mb-3">{note}{subject ? <> Subject: <strong className="font-semibold">{subject}</strong></> : null}</p>
      <textarea aria-labelledby={`${id}-title`} value={value} onChange={e => setValue(e.target.value)} rows={id === 'email' ? 16 : 9} className={`${input} leading-relaxed resize-y`} />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button onClick={copy} className={primary}>Copy</button>
        {id === 'email' && <a href={`mailto:?subject=${encodeURIComponent(subject ?? '')}&body=${encodeURIComponent(value.replace(/\n/g, '\r\n'))}`} onClick={() => capture('rep_pack_email_opened', {})} className={quiet}>Open in my email</a>}
        <span aria-live="polite" className="text-[14px] dark:text-gray-300 text-gray-700">{said}</span>
      </div>
    </section>
  )
}

// One A4 page. Sizes are in cqw (hundredths of the poster's own width), so what
// is on screen is exactly what prints. White paper and little ink on purpose.
function Poster({ link, invite }: { link: string; invite: boolean }) {
  const qr = useMemo(() => qrPath(link), [link])
  const shown = invite ? link.replace(/^https:\/\//, '') : 'demist.app'
  return (
    <section aria-labelledby="poster-title">
      <style>{'@media print { @page { size: A4 portrait; margin: 0 } html, body { background: #fff !important } }'}</style>
      <div className="print:hidden">
        <h2 id="poster-title" className="text-[19px] font-semibold mt-8">3. A poster to print</h2>
        <p className="text-[14px] leading-relaxed dark:text-gray-300 text-gray-700 mt-1 mb-4">A4. To keep it as a file, choose Save as PDF where you pick the printer. Check the noticeboard rules before you put it up.</p>
        <button onClick={() => { capture('rep_pack_poster_printed', { invite }); window.print() }} className={`${primary} mb-5`}>Print the poster</button>
      </div>
      <div className="[container-type:inline-size] w-full max-w-[460px] aspect-[210/297] bg-white text-[#1B1329] border border-black/15 print:border-0 print:max-w-none print:w-[210mm] print:h-[296mm] print:aspect-auto overflow-hidden">
        <div className="h-full flex flex-col px-[8cqw] pt-[9cqw] pb-[7cqw]">
          <p className="text-[12.2cqw] font-extrabold leading-[0.98] tracking-[-0.035em]">{POSTER.headline.map(l => <span key={l} className="block">{l}</span>)}</p>
          <p className="mt-[6cqw] text-[4.3cqw] leading-[1.38] max-w-[74cqw]">{POSTER.body}</p>
          <div className="mt-auto flex items-end gap-[5cqw]">
            <svg viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" role="img" aria-label={`QR code for ${shown}`} className="shrink-0 w-[42cqw] -ml-[4cqw] -mb-[4cqw]">
              <rect width={qr.size} height={qr.size} fill="#fff" /><path d={qr.d} fill="#000" />
            </svg>
            <div className="min-w-0 pb-[1cqw]">
              <p className="text-[7.4cqw] font-extrabold tracking-[-0.03em] leading-none text-[#5B3F8F]">Demist</p>
              <p className="mt-[1.6cqw] text-[3.1cqw] font-semibold break-words">{shown}</p>
              <p className="mt-[2.4cqw] text-[3.1cqw] leading-[1.4]">{POSTER.free}{invite ? ` ${POSTER.invite}` : ''}</p>
            </div>
          </div>
          <div className="mt-[7cqw] pt-[3cqw] border-t border-[#1B1329]/30 text-[2.35cqw] leading-[1.45]">
            <p>{POSTER.permission}</p>
            <p className="mt-[1cqw]">Made by the charity Graceful Minds.</p>
          </div>
        </div>
      </div>
    </section>
  )
}
