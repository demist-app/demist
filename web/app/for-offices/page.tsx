import type { Metadata } from 'next'
import Link from 'next/link'

// One page for university disability and accessibility teams, linked only from
// the office emails (growth/send-offices.mjs). Not indexed and not in the
// sitemap until the Graceful Minds launch event (eng review 2026-11-30, D5).
// Every privacy line here must match lib/faq.ts and app/privacy/page.tsx;
// recheck both before editing. Text lives in plain strings, not multi-line JSX,
// because the JSX compiler here drops spaces around entities.
export const metadata: Metadata = {
  title: 'Demist for disability and accessibility teams',
  description: 'What Demist does in a lecture, how student data is handled, accessibility, and how to share it with your students.',
  robots: { index: false, follow: false },
}

const REVIEWED = '1 December 2026'
const CONTACT = 'shivam@demist.app'

const sections: { heading: string; points: string[] }[] = [
  {
    heading: 'What a student sees in a lecture',
    points: [
      'A live transcript of what the lecturer is saying.',
      'Cards that explain difficult words in plain English as the lecturer says them, and can translate them into the student\'s own language.',
      'After the lecture: notes the student can revise from, plus a glossary and flashcards of the words they met.',
      'A calm, simple screen with few choices, designed with neurodivergent students in mind.',
    ],
  },
  {
    heading: 'Which devices',
    points: [
      'Windows laptops: the full version, free from the Microsoft Store.',
      'Macs with Apple Silicon (M1 or newer): a beta. It is not notarised by Apple yet, so macOS shows a security warning the first time it opens; our install guide covers that step.',
      'Other laptops and Chromebooks: the browser version at demist.app. With your link it covers a few lectures, because browser transcription runs on our servers.',
    ],
  },
  {
    heading: 'How student data is handled',
    points: [
      'In the Windows app, transcription, word explanations, translation and notes run on the student\'s own computer. The lecture audio never leaves that computer and is not stored by us. The optional study tools, such as asking a question or making a quiz, send lecture text to our server and OpenAI, and the app asks the student first.',
      'Saved to the student\'s account: the words detected and their explanations, flashcards and the list of lectures. A written transcript, and the notes made from it, are kept only if the student has told Demist about a support need, or the lecturer has given permission for that module.',
      'Accounts are stored with Supabase in the EU (Ireland).',
      'In the browser version, and for recordings a student uploads, audio is transcribed by Groq or OpenAI, and word explanations and notes are written by OpenAI, all in the United States under their data processing agreements. Audio is not stored by us, and nothing sent is used to train their systems.',
      'Usage statistics are linked to an account ID, never to transcript text or the words a student saved.',
      'We do not share anything about individual students with the university or anyone else.',
      'Students can delete their account and everything in it at any time from Settings. It takes effect immediately.',
    ],
  },
  {
    heading: 'Why this helps with lecture recording policies',
    points: [
      'On a Windows laptop no recording leaves the lecture room, and the written transcript is only kept under the support need or lecturer permission rule above. Many recording policies are written with uploaded recordings in mind, which this avoids.',
    ],
  },
  {
    heading: 'How to share it',
    points: [
      'Your office has its own link, in the email we sent you (demist.app/uni/ followed by your code).',
      'Students open the link and sign up themselves. There is nothing for the university to buy, install or manage.',
      'Students who use your link get Demist Pro free until 30 June 2027.',
      'After that, Demist Pro for your students would cost £19.99 per student per year, invoiced to the university. We will ask before anything is charged.',
    ],
  },
  {
    heading: 'What it will not do',
    points: [
      'It does not replace a human note-taker or a live captioner.',
      'Explanations and notes are written automatically and can sometimes be wrong. The app tells students to check anything important.',
    ],
  },
]

const accessibility = {
  tested: 'Tested on 1 December 2026 with axe-core 4.14 against WCAG 2.2 level AA, on the home, sign-in, lecturer, lecture notes, privacy and university offer pages, in light and dark themes, at desktop and phone widths. This is a test result, not a claim of full conformance.',
  fixed: ['Low-contrast hint text across the site (fixed the same day).'],
  known: [
    'On the privacy page, some links are shown by colour alone, without an underline.',
    'On the privacy page, one link\'s spoken name differs from its visible text.',
    'On the sign-in page, one hint line is below the contrast minimum.',
  ],
  notYet: 'Not yet tested: the recording screen, the Windows app, and keyboard-only and screen reader (NVDA) passes. These are planned by 11 December 2026 and this page will be updated with the results.',
}

export default function ForOfficesPage() {
  const muted = 'dark:text-gray-400 text-gray-700'
  const card = 'rounded-2xl p-6 dark:bg-white/[0.04] bg-white border dark:border-white/[0.08] border-black/[0.08]'
  return (
    <main className="min-h-dvh dark:bg-[#110B1C] bg-[#F3F0F8] dark:text-white text-gray-900 px-6 py-16">
      <div className="max-w-[680px] mx-auto">
        <Link href="/" className="text-[11px] font-bold tracking-[0.2em] dark:text-brand-400/70 text-brand-700 uppercase dark:hover:text-brand-400 hover:text-brand-600 transition-colors">
          ← Demist
        </Link>
        <h1 className="text-[32px] sm:text-[40px] font-bold tracking-tight leading-[1.1] mt-8 mb-4">Demist for disability and accessibility teams</h1>
        <p className="text-[17px] leading-relaxed dark:text-gray-300 text-gray-700 mb-12">
          {'Demist is a lecture app from Graceful Minds, a UK charity that supports neurodivergent young people. It helps students who find lectures hard to follow: students with ADHD, dyslexia or hearing loss, anxious students, and students for whom English is an additional language.'}
        </p>

        <div className="space-y-10 text-[15px] leading-relaxed">
          {sections.map(s => (
            <section key={s.heading}>
              <h2 className="text-[19px] font-semibold mb-3">{s.heading}</h2>
              <ul className={`list-disc pl-5 space-y-2 ${muted}`}>
                {s.points.map(p => <li key={p}>{p}</li>)}
              </ul>
            </section>
          ))}

          <section className={card}>
            <h2 className="text-[19px] font-semibold mb-3">Accessibility</h2>
            <p className={`${muted} mb-4`}>{accessibility.tested}</p>
            <h3 className="text-[15px] font-semibold mb-1">Fixed</h3>
            <ul className={`list-disc pl-5 space-y-1 mb-4 ${muted}`}>{accessibility.fixed.map(t => <li key={t}>{t}</li>)}</ul>
            <h3 className="text-[15px] font-semibold mb-1">Known issues we are fixing</h3>
            <ul className={`list-disc pl-5 space-y-1 mb-4 ${muted}`}>{accessibility.known.map(t => <li key={t}>{t}</li>)}</ul>
            <p className={muted}>{accessibility.notYet}</p>
          </section>

          <section>
            <h2 className="text-[19px] font-semibold mb-3">Talk to us</h2>
            <p className={muted}>
              {'Happy to do a 15-minute call, or a demo on a real lecture. Email '}
              <a href={`mailto:${CONTACT}`} className="underline underline-offset-2 dark:text-white text-gray-900">{CONTACT}</a>
              {'.'}
            </p>
          </section>

          <p className="text-[13px] dark:text-gray-500 text-gray-600">
            {`Checked against the app on ${REVIEWED}. More: `}
            <Link href="/privacy" className="underline underline-offset-2">privacy policy</Link>
            {', '}
            <Link href="/for-lecturers" className="underline underline-offset-2">a page for teaching staff</Link>
            {'.'}
          </p>
        </div>
      </div>
    </main>
  )
}
