import type { Metadata } from 'next'
import Link from 'next/link'
import { FEATURES, type FeatureState } from '@/lib/features'
import { BrandMark } from '@/components/BrandMark'

export const metadata: Metadata = {
  title: 'Privacy Policy',
  robots: { index: true, follow: true },
  alternates: { canonical: 'https://www.demist.app/privacy' },
}

export default function Privacy() {
  const updated = '27 December 2026'
  const desktopTools = (FEATURES.desktop_study_tools as FeatureState) === 'on'

  return (
    <main className="min-h-dvh dark:bg-[#110B1C] bg-[#F3F0F8] dark:text-white text-gray-900 px-6 py-16">
      <div className="max-w-[680px] mx-auto">
        <Link href="/" aria-label="Demist home" className="inline-block active:scale-[0.97] transition-transform"><BrandMark /></Link>

        <h1 className="text-[34px] font-bold tracking-tight mt-8 mb-2">Privacy Policy</h1>
        <p className="dark:text-gray-600 text-gray-500 text-[14px] mb-12">Last updated {updated}</p>

        <div className="space-y-10 text-[15px] leading-relaxed">

          <section>
            <h2 className="text-[17px] font-semibold mb-3">What Demist does</h2>
            <p className="dark:text-gray-400 text-gray-700">
              Demist transcribes your lectures, reads them back, and explains and translates unfamiliar terminology in real time, building a personal glossary for you to review. Built for students who find lectures harder to follow, this policy explains what data we collect, why, and how it is handled.
            </p>
          </section>

          <section>
            <h2 className="text-[17px] font-semibold mb-3">Using Demist without an account</h2>
            <p className="dark:text-gray-400 text-gray-700">
              In the Windows desktop app you can choose <span className="dark:text-white text-gray-900 font-medium">Start without an account</span>. We then create an anonymous account that has no email address and no name attached to it. Your glossary, flashcards and session history are stored against that anonymous account so the app works normally. Because there is no email address on it, there is no way for us, or for you, to recover it if this device&apos;s storage is cleared or the app is reinstalled. You can add an email later in Settings to make it recoverable; doing so upgrades the same account rather than creating a new one.
            </p>
          </section>

          <section>
            <h2 className="text-[17px] font-semibold mb-3">Data we collect</h2>
            <ul className="space-y-3 dark:text-gray-400 text-gray-700">
              <li><span className="dark:text-white text-gray-900 font-medium">Email address</span>: used for authentication via a one-time code, to contact you if you join the Pro waitlist, and to tell you before a free Pro trial or free month of Pro ends and on the day it does. We also send offers and news, but only to people who have agreed to them, as set out under Offers and news emails below. On the desktop app an email is optional, as described above.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Audio recordings</span>: in the web app, microphone audio is captured in short chunks, sent to Groq or OpenAI for transcription, and immediately discarded. In the desktop app audio never leaves your device at all, as set out in the desktop section below. We never store audio files on our servers. The one exception to keeping no audio at all is listen back in the Windows desktop app, described in the desktop section: that recording is kept on your own computer, never uploaded.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Transcripts</span>: for live microphone sessions we save a transcript only if you&apos;ve declared a support need in your profile, or your lecturer has consented for your module. For recordings you upload or capture from an officially provided source, transcripts are saved to your account.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Lecture notes</span>: on the website and in the iPhone app (version 1.0.2 and later), when notes are made for a lecture (when you press Make notes, or automatically after a lecture you record there), that lecture&apos;s saved transcript is sent to OpenAI to write them. This only happens for a lecture whose transcript was saved under the consent rules above. The notes are saved with the lecture and deleted with it. In the Windows desktop app notes are written on your own computer and nothing is sent.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Shared notes</span>: if you press Share with classmates on a lecture&apos;s notes, a copy of those notes (headings, points, and the lecturer&apos;s words about dates and reminders) is saved on our server and anyone with the link can read it. If you have changed your notes, your changed version is what is shared. The link is long and random, the page is hidden from search engines, and it does not show your name or your transcript. Stop sharing, or delete the lecture or your account, and our shared copy is deleted. Someone who has already saved a copy to their own Demist keeps that copy. The same applies to notes made in the Windows app.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Your changes to notes</span>: if you edit a lecture&apos;s notes, your version is saved in your account beside the original. Deleting the lecture deletes both.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Study tools</span>: on the website{desktopTools ? ', in the Windows app' : ''} and in the iPhone app (version 1.0.5 and later), these tools send text to OpenAI only when you press them. Ask sends your question and that lecture&apos;s transcript. Quiz, shorter notes, notes in your language and exam sheets send the notes; an exam sheet also uses what your lecturer said about the exam. Explain more simply sends one point and the notes around it. We keep your questions and answers, quizzes and quiz results, and what the tools made, in your account so you can come back to them. Only you can see them. They are deleted with your account, and those made from one lecture are deleted with that lecture. We count how often each tool is used, never what you asked.{desktopTools ? ' In the Windows app we ask you before the first one sends anything.' : ' These tools are not in the Windows app.'}</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Timetable and dates</span>: classes you add or import (name, time and place) and the dates you keep (such as an essay deadline, with the lecturer&apos;s sentence it came from) are saved in your account. A calendar file is read on your own device, and only the classes you tick are saved. Only you can see them.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Caption files</span>: if you import captions or a transcript for a recorded lecture, the file is read on your own device and the names of speakers are removed where Demist can recognise them. The text is then saved as that lecture&apos;s transcript. On the website and in the iPhone app (version 1.0.5 and later) it is also sent to OpenAI to find and explain words. In the Windows app that happens on your computer.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Term definitions</span>: in the web app, to define a term we send the flagged term and a short excerpt of surrounding context to OpenAI: a single sentence per term, not the transcript. Nothing sent for definitions is stored by us. In the desktop app definitions are generated on your device and nothing is sent. If you&apos;ve set a translation language and your browser can translate on your device (Chrome), the definition is translated on your device automatically; otherwise the same OpenAI request that generates the definition also translates it.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Detected terms</span>: the terms and definitions picked up from your sessions are stored in your account so you can review them later.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Profile information</span>: course, year of study, and date of birth. Course and year of study are used to tailor term explanations to your level. Date of birth is used only to check that you meet the minimum age of 16 set out in our Terms, including before you share notes or use a group, and to decide whether we may email you study reminders, offers and updates. It is never shared and is not used for anything else.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Support need</span>: an optional, self-declared category (hearing, reading/dyslexia, focus/attention, language, none of these, or unspecified) used only to unlock full transcript saving without requiring lecturer consent each time. Choosing &quot;none of these&quot; means microphone transcripts are saved only where your lecturer has consented for the module, which is the stricter setting. You choose whether to set this, can change it any time in your profile, and it is never shared or used for any other purpose.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Session data</span>: timestamps and duration of recording sessions. Used to calculate your streak and weekly stats.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Flashcard history</span>: your grading responses (Again / Hard / Good / Easy) used to schedule spaced repetition reviews.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Survey answers</span>: if you answer the short in-app survey (shown once, after a few lectures), your answers are stored in our own database against your account. Only the multiple-choice answers are sent to PostHog; anything you type stays in our database.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Usage analytics</span>: product events (e.g. &quot;recording started&quot;, &quot;flashcard graded&quot;) collected via PostHog to help us improve Demist. Once you sign in these events are linked to your account&apos;s user ID, so they are pseudonymous rather than anonymous: we can tell one person&apos;s activity apart from another&apos;s, but the events themselves carry no email, name, transcript text or term content. PostHog also automatically records unhandled errors, which may include technical details of what the app was doing when something went wrong.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Session replay</span>: on the <span className="dark:text-white text-gray-900 font-medium">web app only</span>, PostHog records how you move through a page: clicks, scrolling, navigation between pages, and where things go wrong (for example a button pressed repeatedly because nothing happened). <span className="dark:text-white text-gray-900 font-medium">All on-screen text is masked before anything leaves your browser</span>, so transcripts, term definitions, and anything you type are never captured as readable text. A replay shows the shape of a page and what was clicked, not what it said. This is used to find places people get stuck, such as steps in the flashcard review flow. It is never enabled in the desktop app, on any screen.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Subscription and payment</span>: if you subscribe to Demist Pro, Stripe handles the payment. <span className="dark:text-white text-gray-900 font-medium">We never see or store your card details</span>: they are entered directly into Stripe&apos;s own payment form and go straight to Stripe. We store only what is needed to know what you have access to, namely your Stripe customer and subscription identifiers, the plan, and the date your current period ends. Your email address is shared with Stripe so it can send receipts and manage the subscription. In the iPhone app, Pro is bought through Apple: Apple takes the payment, and RevenueCat tells us the subscription exists. We store the App Store transaction identifier, the product and the date your current period ends. Neither we nor RevenueCat see your payment details.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Pro waitlist</span>: if you join the waitlist we store your email, which part of the product prompted you, and whether you have confirmed the address. Joining sends you a confirmation link, and we only treat you as being on the list once you click it. We store a one-way hash of that link&apos;s token, never the token itself. This is used only to contact you about Pro, once, when it is ready. You can join without an account.</li>
            </ul>
          </section>

          <section id="offers" className="scroll-mt-8">
            <h2 className="text-[17px] font-semibold mb-3">Offers and news emails</h2>
            <p className="dark:text-gray-400 text-gray-700 mb-3">
              From 27 December 2026 we send marketing emails about Demist: offers on Demist Pro, price changes and news. You get them only if you created your account on our website or in the Windows app on or after that date and did not tick &quot;No thanks&quot;, or if you turned them on yourself. If your account is older than that, you get none unless you turn them on. We send at most one a week, and never to anyone who has told us they are under 18.
            </p>
            <p className="dark:text-gray-400 text-gray-700 mb-3">
              You can stop them at any time, with the link in every email or the switch in your Profile. Stopping them changes nothing else about your account. We do not give your email address to anyone else to market to you.
            </p>
            <p className="dark:text-gray-400 text-gray-700">
              To decide whether to show or send you an offer we look at whether you have paid, how many lectures of five minutes or more you have recorded, and whether you opened our payment form without finishing. We do not look at what was said in your lectures.
            </p>
          </section>

          <section>
            <h2 className="text-[17px] font-semibold mb-3">Third-party services</h2>
            <ul className="space-y-3 dark:text-gray-400 text-gray-700">
              <li><span className="dark:text-white text-gray-900 font-medium">Supabase</span>: database and authentication.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Groq &amp; OpenAI</span>: used by the <span className="dark:text-white text-gray-900 font-medium">web app</span>, and by the iPhone app for explaining terms, writing summaries and lecture notes, the study tools and caption files (it never sends them audio; see the iPhone app section below). In the web app, audio is transcribed using Groq&apos;s and/or OpenAI&apos;s APIs, and term detection uses OpenAI. OpenAI is also used for the study tools{desktopTools ? ', including in the Windows app' : ''}, and to combine notes in a study group when more than one person has added them, including notes added from the Windows app. Unless your browser can translate on your device (Chrome), definition translation also uses OpenAI. Audio is processed in real time and not stored by us. These providers are based in the United States; data is transferred under their data processing agreements and standard contractual clauses, and is not used to train their systems.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">PostHog</span>: product analytics, as described above.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Stripe</span>: payment processing for Demist Pro. Stripe receives your email address and the card details you enter into its own form, and is the only party that sees those details. Stripe is based in the United States and is PCI DSS Level 1 certified; data is transferred under its data processing agreement and standard contractual clauses. If you do not subscribe, nothing is sent to Stripe.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">RevenueCat</span>: manages subscriptions bought in the iPhone app. It receives your Demist account identifier (a random ID, not your name or email) and Apple&apos;s record of the purchase, and tells us when Pro starts, renews or ends. RevenueCat is based in the United States; data is transferred under its data processing agreement and standard contractual clauses. If you never buy Pro in the iPhone app, nothing is sent to RevenueCat.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Resend</span>: sends the emails Demist has to send you, which is your sign-in code, the Pro waitlist confirmation if you joined it, notices that a free Pro trial or free month of Pro is ending, study reminders, and offers and news if you agreed to them. Resend receives your email address and the contents of that email, nothing else.</li>
              <li><span className="dark:text-white text-gray-900 font-medium">Hugging Face</span>: the desktop app&apos;s speech recognition files are bundled in the app, so they are not normally fetched at all. If they are ever missing from an install, the app downloads them from Hugging Face rather than failing outright. From version 1.0.7 its standard term detection files are bundled too. Its translation files, and the optional larger term detection models you can choose in Settings, are downloaded from Hugging Face the first time they are needed and cached on your computer. These are ordinary file downloads. No lecture audio, transcript or personal data is sent, and nothing is uploaded.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-[17px] font-semibold mb-3">Desktop app (your lectures are processed on your computer)</h2>
            <p className="dark:text-gray-400 text-gray-700 mb-3">
              If you use the Demist desktop app (Windows), transcription, translation, and term detection all run locally on your device using open-source software. Your lecture audio and the text derived from it are never sent to Groq, OpenAI, or any other third party for processing while using the desktop app. This covers every route text can take through the app, not only live recording: files you import, slides and transcripts you upload, and looking up a phrase you have selected are all processed on your computer in the same way. {desktopTools ? 'There are two exceptions. The study tools send text to OpenAI when you press them, as described under Study tools, and the app asks you first. The other is what you choose to share:' : 'The exception is what you choose to share:'} if you press Share with classmates or add notes to a study group, those notes are sent to our server, as described under Shared notes and Study groups.
            </p>
            <p className="dark:text-gray-400 text-gray-700 mb-3">
              Speech recognition ships inside the app itself, so transcription works on first launch with no download and no internet connection. From version 1.0.7 the standard term detection model ships inside the app as well, so term cards work from your first lecture too. Translation, and the optional larger term detection models, are downloaded from Hugging Face the first time they are needed, then cached on your computer; until that finishes you get everything else, rather than nothing. The app is built from open-source components; licence and attribution details ship with the app.
            </p>
            <p className="dark:text-gray-400 text-gray-700">
              This changes how data is processed, not whether it&apos;s stored: the same consent rules above still apply to saving a microphone-mode transcript, and detected terms, session timestamps, and flashcard history are still synced to our Supabase database exactly as in the web app, so your glossary and progress stay available across devices. The desktop app also loads its interface from demist.app, so it needs a connection to start.
            </p>
            <p className="dark:text-gray-400 text-gray-700">
              <span className="dark:text-white text-gray-900 font-medium">Lecture notes (desktop app 1.0.12 and later).</span>{' '}Notes are written on your computer by the same software that explains words, from the transcript on that computer. Like the transcript, the finished notes are saved to your account, under the same consent rules. If you open the website and press Make notes there instead, the website&apos;s process above applies.
            </p>
            <p className="dark:text-gray-400 text-gray-700">
              <span className="dark:text-white text-gray-900 font-medium">Listen back (desktop app 1.0.11 and later, Pro).</span>{' '}If you have Pro, the desktop app records the lecture&apos;s audio alongside the transcript so you can play it back later and jump to any part of it. The recording is saved only on your own computer, in the app&apos;s data folder. It is never uploaded to us or anyone else. It is kept only where the transcript is kept: always for system audio, and for the microphone only if you have recorded your lecturer&apos;s consent for that module or a support need, under the same rules as above. Otherwise it is deleted when the lecture ends. You can delete a recording at any time; deleting the lecture or your account also deletes it from this computer. If your Pro ends, recordings stay on your computer and play again if you upgrade.
            </p>
          </section>

          <section>
            <h2 className="text-[17px] font-semibold mb-3">iPhone app</h2>
            <p className="dark:text-gray-400 text-gray-700 mb-3">
              In the iPhone app, your lecture is turned into text by Apple&apos;s speech recognition
              running on the phone itself. Demist only records when your iPhone can do this on the
              device, so lecture audio is never sent to Apple&apos;s servers, to us or to anyone
              else, and it is not stored.
            </p>
            <p className="dark:text-gray-400 text-gray-700">
              To explain a word, the app sends that word and the sentence it came from to our server,
              which asks OpenAI for the explanation, in the same way as the web app. Summaries are
              written the same way, from the list of terms in the lecture. Lecture notes (version 1.0.2
              and later) are written by our server from the saved transcript, as on the website. From
              version 1.0.5 the study tools send text only when you press them, and the app asks you
              before the first one. Your
              transcript is saved under the same consent rules as above, and your terms, flashcards and lectures sync to
              your account. The app sends PostHog the same kind of usage events as the website. You
              can delete your account, and everything in it, from Settings in the app.
            </p>
          </section>

          <section>
            <h2 className="text-[17px] font-semibold mb-3">My Space</h2>
            <p className="dark:text-gray-400 text-gray-700">
              My Space keeps the things you add to it: your list of things to do, the suggestions in
              your toolbox and the messages you save. They are stored in your account so they follow
              you between devices, and only you can see them. We do not read them, analyse them or
              send them to any of the services above, and our usage statistics only count actions,
              such as that a task was added, never what you wrote. When you choose how you are
              feeling, Demist only shows suggestions: that choice is not stored. Everything in My
              Space is deleted with your account.
            </p>
          </section>

          <section id="groups" className="scroll-mt-8">
            <h2 className="text-[17px] font-semibold mb-3">Study groups</h2>
            <p className="dark:text-gray-400 text-gray-700 mb-3">
              A study group is private. Only people who join with its invite link can see its notes, and the person who runs it can change the link or remove someone. Anyone with the invite link can see the group&apos;s name, how many people are in it, and the name and headings of its latest lecture.
            </p>
            <p className="dark:text-gray-400 text-gray-700 mb-3">
              <span className="dark:text-white text-gray-900 font-medium">What the group sees.</span> When you add a lecture&apos;s notes, everyone in the group can read those notes, the dates and reminders the lecturer gave, and the words that were explained. That includes people who join later. They also see the name you choose to show, or &quot;A classmate&quot; if you leave it empty, any lecture you ask for, and anything you write to answer a question in the group. We ask you to agree to this before the first time you share. Your transcript, recordings, email address, date of birth, support need, course details and other lectures are never shown to the group.
            </p>
            <p className="dark:text-gray-400 text-gray-700 mb-3">
              <span className="dark:text-white text-gray-900 font-medium">Combining notes.</span> When more than one person has added notes for a lecture, our server sends those notes to OpenAI to work out which points say the same thing. Names and account details are not sent.
            </p>
            <p className="dark:text-gray-400 text-gray-700 mb-3">
              <span className="dark:text-white text-gray-900 font-medium">This also applies in the Windows app.</span> Notes you choose to add to a group leave your computer. Nothing is added unless you press the button.
            </p>
            <p className="dark:text-gray-400 text-gray-700">
              <span className="dark:text-white text-gray-900 font-medium">Taking notes back.</span> You can take your notes out of a group at any time, and they are removed from the combined notes. When you leave a group you choose whether your notes stay. If you are removed from a group, delete the lecture or delete your account, they are deleted. Classmates may already have copied or printed what they read.
            </p>
          </section>

          <section>
            <h2 className="text-[17px] font-semibold mb-3">Reports about shared notes and groups</h2>
            <p className="dark:text-gray-400 text-gray-700">
              If you report something, we keep what you wrote, what it was about, your account if you reported it from inside a group, and your email address if you gave one, so a person at Demist can look into it and reply. The report is emailed to us through Resend. We may read shared notes and a group&apos;s notes to deal with a report. We keep a record of what we decided, by whom and when. A report and its record are deleted 2 years after we finish with it. We do not tell the group, or the person who shared the notes, who reported it. To stop misuse of the form we keep a scrambled mark of your internet address for about a day, never the address itself. If we stop an account from sharing, we keep a note of that with the account. We may give information to the police or another authority where the law requires it or someone is at risk.
            </p>
          </section>

          <section>
            <h2 className="text-[17px] font-semibold mb-3">Reviews</h2>
            <p className="dark:text-gray-400 text-gray-700">
              If you send us a review, we store what you wrote, the name and course you gave, and whether you were signed in, but not which account is yours. We read it first, and if we approve it, it is shown publicly on our website. Reviews are not linked to your account, so they are not deleted with it. Email us at any time and we will remove yours. To stop spam we keep a one-way mark of your internet address for about a day, never the address itself.
            </p>
          </section>

          <section>
            <h2 className="text-[17px] font-semibold mb-3">Data sharing</h2>
            <p className="dark:text-gray-400 text-gray-700">
              We do not sell, rent, or share your personal data with any third party outside of the services listed above, except where the law requires it or someone is at risk, as described above.
            </p>
          </section>

          <section>
            <h2 className="text-[17px] font-semibold mb-3">Data retention and deletion</h2>
            <p className="dark:text-gray-400 text-gray-700">
              Your data is kept for as long as your account is active. You can delete your account and everything stored against it (profile, transcripts, notes, study tool results, timetable, dates, notes you added to groups, detected terms, sessions and flashcard history) at any time and without asking us, from <span className="dark:text-white text-gray-900 font-medium">Settings → Delete account</span>. This takes effect immediately and cannot be undone. If you would rather we did it, or you can no longer sign in, email the address below and we&apos;ll process the request within 30 days. If you ran a study group, it passes to the member who has been in it longest. A report you made is kept after your account is deleted, without your account attached to it.
            </p>
          </section>

          <section>
            <h2 className="text-[17px] font-semibold mb-3">Cookies</h2>
            <p className="dark:text-gray-400 text-gray-700">
              We use a session cookie to keep you signed in, and PostHog sets its own cookie so that your product events can be recognised as coming from the same browser between visits. We do not use advertising cookies, and we do not sell or share any of this with advertisers.
            </p>
          </section>

          <section>
            <h2 className="text-[17px] font-semibold mb-3">Contact</h2>
            <p className="dark:text-gray-400 text-gray-700">
              Questions about this policy or your data: <a href="mailto:privacy@demist.app" className="dark:text-brand-400 text-brand-700 dark:hover:text-brand-300 hover:text-brand-600 transition-colors">privacy@demist.app</a>
            </p>
          </section>

          <section>
            <h2 className="text-[17px] font-semibold mb-3">Complaints</h2>
            <p className="dark:text-gray-400 text-gray-700">
              If you have a concern about how we handle your data, email <a href="mailto:privacy@demist.app" className="dark:text-brand-400 text-brand-700 dark:hover:text-brand-300 hover:text-brand-600 transition-colors">privacy@demist.app</a>. We&apos;ll acknowledge your complaint within 30 days. You also have the right to complain to the UK Information Commissioner&apos;s Office (<a href="https://ico.org.uk" className="dark:text-brand-400 text-brand-700 dark:hover:text-brand-300 hover:text-brand-600 transition-colors">ico.org.uk</a>).
            </p>
          </section>

        </div>

        <div className="mt-16 pt-8 border-t dark:border-white/[0.05] border-black/[0.08]">
          <Link href="/" className="text-[13px] dark:text-gray-600 text-gray-500 dark:hover:text-gray-400 hover:text-gray-700 transition-colors">
            ← Back to Demist
          </Link>
        </div>
      </div>
    </main>
  )
}
