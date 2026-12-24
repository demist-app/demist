import type { Metadata } from 'next'
import Link from 'next/link'
import { BrandMark } from '@/components/BrandMark'

export const metadata: Metadata = {
  title: 'Terms of Service',
  robots: { index: true, follow: true },
  alternates: { canonical: 'https://www.demist.app/terms' },
}

export default function Terms() {
  const updated = '24 December 2026'

  return (
    <main className="min-h-dvh dark:bg-[#110B1C] bg-[#F3F0F8] dark:text-white text-gray-900 px-6 py-16">
      <div className="max-w-[680px] mx-auto">
        <Link href="/" aria-label="Demist home" className="inline-block active:scale-[0.97] transition-transform"><BrandMark /></Link>

        <h1 className="text-[34px] font-bold tracking-tight mt-8 mb-2">Terms of Service</h1>
        <p className="text-gray-600 text-[14px] mb-12">Last updated {updated}</p>

        <div className="space-y-10 text-[15px] leading-relaxed">

          <section>
            <h2 className="text-[17px] font-semibold mb-3">About Demist</h2>
            <p className="dark:text-gray-400 text-gray-600">
              Demist transcribes lectures, reads them back, and explains and translates unfamiliar terminology in real time for university students, including those who find lectures harder to follow. It is provided as-is to support personal learning. By using Demist, you agree to these terms.
            </p>
          </section>

          <section>
            <h2 className="text-[17px] font-semibold mb-3">Who can use Demist</h2>
            <p className="dark:text-gray-400 text-gray-600">
              You must be 16 or over to use Demist. We ask for your date of birth when you set up your account and check it against this requirement.
            </p>
            <p className="dark:text-gray-400 text-gray-600 mt-4">
              This is because recording a lecture also records other people, including your lecturer, and the section below makes obtaining any consent that requires your own responsibility. That is a reasonable thing to ask of a student in sixth form or above, and not something we are willing to ask of a younger child. If you are under 16, please do not create an account. If you already have one, contact us at hello@demist.app and we will remove it and send you a copy of anything stored against it.
            </p>
          </section>

          <section>
            <h2 className="text-[17px] font-semibold mb-3">Acceptable use</h2>
            <p className="dark:text-gray-400 text-gray-600">
              Demist is for your own study, and for sharing study notes with classmates on your course. Share only notes you are allowed to share: your university or lecturer may have rules about this. You are responsible for ensuring you have any permissions required to record or process lectures at your institution: in microphone mode, transcripts are only saved if you've declared a support need in your profile or your lecturer has given written consent. Do not use Demist to redistribute others&apos; lecture content publicly or in any way that infringes copyright or performers&apos; rights.
            </p>
            <p className="dark:text-gray-400 text-gray-600 mt-4">
              Separately from that: it is your own responsibility, not Demist&apos;s, to obtain any consent required by law before recording another person, including a lecturer or other speakers, in your jurisdiction and at your institution. Demist does not verify or enforce this on your behalf, whatever your device or account settings say about what happens to a transcript afterward.
            </p>
          </section>

          <section id="sharing" className="scroll-mt-8">
            <h2 className="text-[17px] font-semibold mb-3">Sharing notes and study groups</h2>
            <p className="dark:text-gray-400 text-gray-600">
              You must be 16 or over to share notes or use groups, and we need your date of birth first. Share only notes you are allowed to share. The notes you share stay yours. You allow us to store them, show them to the people you share them with, and combine them with your classmates&apos; notes, for as long as they are shared.
            </p>
            <p className="dark:text-gray-400 text-gray-600 mt-4">
              Do not use shared notes or study groups to:
            </p>
            <ul className="mt-2 list-disc pl-5 space-y-2 dark:text-gray-400 text-gray-600">
              <li>bully, harass, threaten or humiliate anyone, or attack people for who they are, such as their race, religion, disability, sex or sexuality</li>
              <li>share anything illegal, including sexual content about a child, support for terrorism, or threats of violence</li>
              <li>share pornography, or encourage suicide, self-harm, eating disorders, serious violence, taking harmful substances or dangerous stunts</li>
              <li>share private information or intimate images of another person, or links to them</li>
              <li>cheat in an assessment, or share exam papers or answers you are not meant to have</li>
              <li>advertise, sell, run a scam or pretend to be someone else</li>
            </ul>
            <p className="dark:text-gray-400 text-gray-600 mt-4">
              Lecture notes that explain a difficult subject as part of a course, such as suicide in a psychology lecture, are allowed.
            </p>
            <p className="dark:text-gray-400 text-gray-600 mt-4">
              <span className="dark:text-white text-gray-900 font-medium">How we protect people.</span> Groups are private and small, with no public list, private messages or pictures. We do not use automatic tools to scan what people share, so we rely on reports. A person reads every report. When we learn that something is illegal or breaks these rules, we take it down quickly:
            </p>
            <ul className="mt-2 list-disc pl-5 space-y-2 dark:text-gray-400 text-gray-600">
              <li><span className="dark:text-white text-gray-900 font-medium">Terrorism:</span> we look at these reports first and take the content down as soon as we have checked it. We remove any account we have reason to believe is run by or for a banned terrorist organisation.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Sexual abuse or exploitation of children:</span> we look at these reports first, take the content down as soon as we see it, close the account and report it to the authorities.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Other illegal content,</span> such as threats, harassment, hate, fraud or encouraging suicide or serious self-harm: we take it down as soon as we have reason to believe it is illegal.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Content that can harm under-18s,</span> such as bullying or anything else on the list above: we take it down for everyone, not only for people under 18.</li>
            </ul>
            <p className="dark:text-gray-400 text-gray-600 mt-4">
              We may also close a group, or stop someone from sharing.
            </p>
            <p className="dark:text-gray-400 text-gray-600 mt-4">
              <span className="dark:text-white text-gray-900 font-medium">Reporting.</span> Use Report on shared notes, on a group&apos;s invite page or inside a group, or email <a href="mailto:hello@demist.app" className="text-brand-700 dark:text-brand-400 underline underline-offset-2">hello@demist.app</a> with the link. You do not need an account, so a lecturer or anyone else can ask for something to be removed. We aim to look at every report within 2 working days, and sooner where someone may be at risk. If someone is in immediate danger, call the emergency services first.
            </p>
            <p className="dark:text-gray-400 text-gray-600 mt-4">
              <span className="dark:text-white text-gray-900 font-medium">If you disagree.</span> If we take down your notes, close your group or stop you sharing, or if you think we handled a report wrongly or are not keeping to our duties, email <a href="mailto:hello@demist.app" className="text-brand-700 dark:text-brand-400 underline underline-offset-2">hello@demist.app</a>. A person will look at it again promptly and tell you what we decided. If we were wrong, we put it back. You may also have the right to bring a claim for breach of contract if we removed your content or restricted your account in a way these terms do not allow.
            </p>
          </section>

          <section>
            <h2 className="text-[17px] font-semibold mb-3">Automatically generated content &amp; no professional advice</h2>
            <p className="dark:text-gray-400 text-gray-600">
              Term definitions, summaries, notes, combined class notes, translations, quizzes, exam sheets and answers to your questions are generated automatically and may occasionally be inaccurate, incomplete, or misleading. Dates Demist suggests are guesses from what was said, so confirm every deadline with your university. Class notes in a group also contain what other students wrote, which we do not check. None of this is professional, medical, legal, or academic advice. Always verify anything important against your course materials, textbooks, or a qualified professional.
            </p>
          </section>

          <section>
            <h2 className="text-[17px] font-semibold mb-3">Limitation of liability</h2>
            <p className="dark:text-gray-400 text-gray-600">
              To the fullest extent permitted by law, Demist and its creators are not liable for any loss or damage arising from your use of the service or reliance on automatically generated content. The service is provided without warranties of any kind, express or implied.
            </p>
          </section>

          <section>
            <h2 className="text-[17px] font-semibold mb-3">Accounts &amp; termination</h2>
            <p className="dark:text-gray-400 text-gray-600">
              You may delete your account at any time from your profile settings. We may suspend or terminate accounts that misuse the service, abuse our systems, or violate these terms.
            </p>
          </section>

          <section>
            <h2 className="text-[17px] font-semibold mb-3">Demist Pro</h2>
            <ul className="space-y-3 dark:text-gray-400 text-gray-600">
              <li>Demist Pro is a paid monthly or annual subscription, billed automatically until cancelled. Payments are processed by Stripe; we never see or store your card details.</li>
              <li>You can cancel anytime from your profile page, which opens Stripe&apos;s billing portal. Cancelling stops future billing; access continues until the end of the period already paid for.</li>
              <li>Accounts created from 2 December 2026 get Pro free for their first 7 days, with no card required (accounts created between 19 November and 1 December 2026 got 14 days, and between 23 September and 18 November 2026, 30 days). When the free period ends the account moves to the free plan automatically; nothing is charged and nothing is deleted, but lectures older than the free history window (3 days for accounts created from 2 December 2026, 7 days before that) are hidden until you upgrade.</li>
              <li>Everyone who confirmed their email on the Pro waitlist before launch received one free month of Pro automatically, at no cost and with no card required.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-[17px] font-semibold mb-3">Changes to these terms</h2>
            <p className="dark:text-gray-400 text-gray-600">
              We may update these terms from time to time. We&apos;ll update the date at the top of this page when we do. Continued use of Demist after a change means you accept the updated terms.
            </p>
          </section>

          <section>
            <h2 className="text-[17px] font-semibold mb-3">Contact</h2>
            <p className="dark:text-gray-400 text-gray-600">
              Questions about these terms: <a href="mailto:hello@demist.app" className="text-brand-700 dark:text-brand-400 hover:text-brand-800 dark:hover:text-brand-300 transition-colors">hello@demist.app</a>
            </p>
          </section>

        </div>

        <div className="mt-16 pt-8 border-t dark:border-white/[0.05] border-black/[0.08]">
          <Link href="/" className="text-[13px] text-gray-600 hover:text-gray-400 transition-colors">
            ← Back to Demist
          </Link>
        </div>
      </div>
    </main>
  )
}
