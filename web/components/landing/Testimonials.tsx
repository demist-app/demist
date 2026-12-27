import { TESTIMONIALS } from '@/lib/testimonials'

/** Real quotes only (lib/testimonials.ts). Nothing at all while there are none. */
export function Testimonials({ compact = false }: { compact?: boolean }) {
  if (TESTIMONIALS.length === 0) return null
  return (
    <section id="students" className={compact ? '' : 'relative z-10 px-5 sm:px-12 py-16 sm:py-20 max-w-6xl mx-auto'}>
      <h2 className={compact ? 'text-[19px] font-semibold mb-4' : 'text-[28px] sm:text-[38px] font-bold tracking-tight leading-tight text-balance text-center mb-10'}>What students say.</h2>
      <div className={`flex flex-wrap gap-4 ${compact ? '' : 'justify-center'}`}>
        {TESTIMONIALS.map(t => (
          <figure key={t.quote} className="rounded-3xl p-6 w-full sm:max-w-[340px] flex flex-col" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
            <blockquote className="text-[15px] leading-relaxed mb-4">&ldquo;{t.quote}&rdquo;</blockquote>
            <figcaption className="mt-auto text-[13px]" style={{ color: 'var(--fg-muted)' }}>
              <span className="font-semibold" style={{ color: 'var(--fg)' }}>{t.name}</span>{t.detail ? `, ${t.detail}` : ''}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  )
}
