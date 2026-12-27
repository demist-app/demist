import { TESTIMONIALS } from '@/lib/testimonials'

/** Real quotes only (lib/testimonials.ts). Nothing at all while there are none.
 *  The quotes stay in English on every page: a translation is not what was said. */
export function Testimonials({ compact = false, title = 'What students say.' }: { compact?: boolean; title?: string }) {
  if (TESTIMONIALS.length === 0) return null
  return (
    <section id="students" className={compact ? '' : 'relative z-10 px-5 sm:px-12 py-16 sm:py-20 max-w-6xl mx-auto'}>
      <h2 className={compact ? 'text-[19px] font-semibold mb-4' : 'text-[28px] sm:text-[38px] font-bold tracking-tight leading-tight text-balance text-center mb-10'}>{title}</h2>
      <div className={compact ? 'grid sm:grid-cols-2 gap-4' : 'flex flex-wrap gap-4 justify-center'}>
        {TESTIMONIALS.map(t => (
          <figure key={t.quote} lang="en" className={`rounded-3xl p-6 flex flex-col ${compact ? '' : 'w-full sm:max-w-[340px]'}`} style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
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
