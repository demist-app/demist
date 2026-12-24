// /course-rep: words and a poster for a course rep or society telling their
// year about Demist.
//
// RULES: every claim comes from lib/faq.ts, lib/lecturerPage.ts or the plan
// limits, so check here when those change. Recording always comes with the
// permission line. An invite link always says what the sender gets from it.
// Never the word "AI", never an em dash, no phone app.
import { LIMITS } from './entitlementRules'

export const REP_URL = 'https://www.demist.app/course-rep'
export const PLAIN_LINK = 'https://www.demist.app/?utm_source=course_rep'
export const LECTURER_LINK = 'https://www.demist.app/for-lecturers'
const NOTES = LIMITS.free.notesPerMonth

export const PERMISSION = 'Only record a lecture if your lecturer has said yes, or you have a support need that allows it.'

export const chatMessage = (link: string, invite: boolean) => `If lectures go too fast for you, have a look at Demist. It is a free app from the charity Graceful Minds. It shows what the lecturer is saying as text, explains the difficult words as they come up, and writes notes afterwards (${NOTES} lectures a month on the free plan). It works in your browser for short recordings, and there is a free Windows app for whole lectures.

${PERMISSION}

${link}${invite ? '\n\n(That is my invite link. A new account gets Pro free for 30 days, and I get a month of Pro if you record a lecture of 10 minutes or more.)' : ''}`

export const LECTURER_SUBJECT = 'Using Demist in your lectures'
export const lecturerEmail = () => `Dear [lecturer's name],

I am the course rep for [course]. Some of us would like to use Demist in your lectures, and I wanted to ask you first.

Demist is a free app from the charity Graceful Minds. It shows a live transcript on the student's own screen, explains subject words as you say them, and writes notes afterwards. Automatic transcripts can be wrong, and the app says so.

Are you happy for students on the course to use it and keep a transcript for their own study? If there are sessions or parts you would rather leave out, please tell me and I will pass that on.

What happens to the recording:
- A transcript is kept, in the student's own account, only when the student says you have given permission, or they have a support need.
- In the Windows app, speech is turned into text on the student's own computer. With the paid plan, a student can also keep the audio there. It is never put on a server.
- In a web browser, the sound goes to Demist's server to be turned into text and is not kept afterwards.

There is nothing for you to set up. There is more for lecturers here: ${LECTURER_LINK}

If you would rather we did not use it, that is no problem. I will let everyone know.

Thank you,
[your name]`

export const POSTER = {
  headline: ['Lost the thread', 'in a lecture?'],
  body: 'Demist writes down what the lecturer says, explains the difficult words as they come up, and gives you notes to revise from.',
  free: 'Free to use. No card needed.',
  invite: 'New accounts get Pro free for 30 days.',
  permission: 'Ask your lecturer before you record, unless you have a support need that allows it. Transcripts are automatic and can be wrong.',
}
