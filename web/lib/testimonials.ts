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

// Both checked and agreed this wording, their first name and their subject,
// as told by the owner on 27 December 2026. Do not edit without asking them.
export const TESTIMONIALS: Testimonial[] = [
  {
    quote: 'When I started medicine two years ago I kept getting lost in lectures and seminars. With Demist I can follow much more easily, because I don’t have to stop and search for a term and lose my train of thought. It’s also excellent for revision and recaps afterwards.',
    name: 'Eashan',
    detail: 'medical student',
  },
  {
    quote: 'I had no technical background, and Demist explained every new concept as it came up, so I could follow each part of the session. I also like that the Windows app transcribes on my own computer.',
    name: 'Taran',
    detail: 'computer science student',
  },
]
