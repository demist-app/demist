import { cache } from 'react'
import { createAdminClient } from '@/lib/supabaseAdmin'

// What students have said about Demist (migrations 055 and 056): sent in at
// /review and approved, or added, at /admin/reviews. Server only.
//
// Real quotes only, word for word, from people who agreed to be shown here.
// Never written, tidied into something they did not say, or filled in as a
// placeholder: invented reviews are illegal under UK consumer law as well as
// dishonest. The section does not appear at all while nothing is shown.
export interface Testimonial {
  id: string
  quote: string
  /** As they agreed to be named: a first name is enough. */
  name: string
  /** Course, year or university, only if they agreed to it. */
  detail: string | null
}

/** The reviews on show, newest first. */
export const getTestimonials = cache(async (): Promise<Testimonial[]> => {
  try {
    const { data, error } = await createAdminClient()
      .from('testimonials').select('id, quote, name, detail')
      .eq('shown', true).order('created_at', { ascending: false }).limit(50)
    if (error) throw new Error(`testimonials: ${error.code} ${error.message}`)
    return data
  } catch (e) {
    // While building, a missing section beats a failed deploy. Afterwards,
    // throwing makes Next keep serving the last good copy of the page.
    if (process.env.NEXT_PHASE !== 'phase-production-build') throw e
    console.error('[demist] built without reviews:', (e as Error).message)
    return []
  }
})
