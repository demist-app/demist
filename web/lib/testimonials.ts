// What students have said about Demist, for the home page.
//
// Real quotes only, word for word, from people who agreed to be shown here.
// Never written, tidied into something they did not say, or filled in as a
// placeholder: invented reviews are illegal under UK consumer law as well as
// dishonest. The section does not appear at all while this list is empty.
export interface Testimonial {
  quote: string
  /** As they agreed to be named: a first name is enough. */
  name: string
  /** Course, year or university, only if they agreed to it. */
  detail?: string
}

export const TESTIMONIALS: Testimonial[] = []
