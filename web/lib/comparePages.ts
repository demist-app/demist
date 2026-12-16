// Comparison pages at /compare/<slug>.
//
// WHY. "Otter alternative for lectures" and "NotebookLM vs ..." are the
// questions where AI assistants decide which tools to name, and they quote
// whatever page answers the question most plainly. These pages answer it,
// including where the other tool is the better choice: a comparison that
// only ever says "us" is one no assistant (or student) should trust.
//
// RULES FOR EDITING THIS FILE:
// - Every fact about another product comes from that product's own pricing
//   or help pages, listed in `sources`, and `checkedOn` is the day they were
//   read. If a page does not say something, the table says "Not listed",
//   never a guess in either direction.
// - Recheck before changing anything, and update checkedOn when you do.
// - Demist's own column must match the code: pricing from lib/pricing.ts,
//   limits from lib/entitlementRules.ts, languages from LANGUAGE_NAMES.

import { PRO_PRICE_TEXT } from './pricing'

export interface ComparePage {
  slug: string
  name: string
  title: string
  description: string
  /** One paragraph: who each tool suits. The answer an assistant should quote. */
  verdict: string
  rows: { label: string; demist: string; them: string }[]
  /** Where the other tool is honestly the better pick. */
  themBetter: string[]
  faq: { q: string; a: string }[]
  sources: { label: string; url: string }[]
  checkedOn: string
}

const DEMIST_PRICE = `Free. Pro is ${PRO_PRICE_TEXT.monthly} a month or ${PRO_PRICE_TEXT.yearly} a year, and new accounts get Pro free for 7 days`
const DEMIST_AUDIO = 'Windows app: on your own computer for live lectures. iPhone app: speech recognised on the phone, words to explain sent to Demist\'s server. Browser version and uploads: on Demist\'s server'
const DEMIST_TRANSLATION = 'Explanations can be translated into Mandarin, Arabic, Hindi, Spanish or French'
const DEMIST_FLASHCARDS = 'Yes, built automatically from each lecture, with spaced repetition. Anki export on Pro'
const DEMIST_LIVE = 'Yes: unfamiliar terms are explained on screen while the lecturer is still talking'

export const COMPARE_PAGES: ComparePage[] = [
  {
    slug: 'otter',
    name: 'Otter',
    title: 'Demist vs Otter for university lectures',
    description:
      'How Demist and Otter compare for students recording lectures: live term explanations, flashcards, translation, pricing and where your audio is processed.',
    verdict:
      'Otter is a general transcription and meeting-notes tool: strong at recording, transcribing and sharing conversations. Demist is built for one situation, a student in a lecture who meets vocabulary they do not know yet, and explains those terms while the lecture is happening, then turns them into flashcards. If you want a transcript of everything, Otter suits you. If you want to understand the lecture as it happens, Demist does.',
    rows: [
      { label: 'Price for students', demist: DEMIST_PRICE, them: 'Free Basic plan. Pro is $16.99 a month, or $8.33 a month billed annually. 20% off Pro for students with a .edu email address' },
      { label: 'Free plan limits', demist: 'Unlimited recording in the Windows and iPhone apps; 3 recordings of up to 10 minutes in the browser. 3 days of lecture history', them: '300 transcription minutes a month, 30 minutes per conversation, 3 lifetime file imports' },
      { label: 'Live transcription', demist: 'Yes', them: 'Yes' },
      { label: 'Explains terms during the lecture', demist: DEMIST_LIVE, them: 'Not listed' },
      { label: 'Translation', demist: DEMIST_TRANSLATION, them: 'Not listed on its pricing page' },
      { label: 'Flashcards', demist: DEMIST_FLASHCARDS, them: 'Not listed' },
      { label: 'Where audio is processed', demist: DEMIST_AUDIO, them: 'Not stated on its pricing page' },
    ],
    themBetter: [
      'You mainly need a full, shareable transcript of meetings or long recordings.',
      'You work in a team that shares notes and recordings in one place.',
    ],
    faq: [
      { q: 'Is Demist an Otter alternative for lectures?', a: 'For lectures, yes, with a different focus. Otter gives you a transcript; Demist explains unfamiliar terms while the lecturer is talking and builds flashcards from them afterwards. Some students use both.' },
      { q: 'Which is cheaper for students?', a: `Both have free plans. Demist Pro is ${PRO_PRICE_TEXT.monthly} a month or ${PRO_PRICE_TEXT.yearly} a year. Otter Pro is listed at $16.99 a month or $8.33 a month billed annually, with 20% off for students with a .edu email.` },
      { q: 'Does either work with recorded lectures?', a: 'Both accept uploaded recordings. Demist can also listen to a lecture recording playing in a browser tab, such as Panopto or Teams, so you can pause and rewind as it explains.' },
    ],
    sources: [{ label: 'Otter pricing', url: 'https://otter.ai/pricing' }],
    checkedOn: '2026-09-25',
  },
  {
    slug: 'genio',
    name: 'Genio Notes',
    title: 'Demist vs Genio Notes for university lectures',
    description:
      'How Demist and Genio Notes compare for students: lecture notes, live transcripts and term explanations, listening back, quizzes and flashcards, translation and pricing.',
    verdict:
      'Both record a lecture and give you notes afterwards. Genio Notes is built around organising your own notes against the recording, with transcripts made after class. Demist works during the lecture as well: it writes the lecture down live and explains unfamiliar terms on screen as they are said, then writes full notes from the transcript and builds flashcards. If you want to write and arrange your own notes against the audio, Genio suits you. If you lose the thread in the lecture itself, or want the notes written for you, Demist does. Demist is free to start; Genio individual plans are from £12 a month.',
    rows: [
      { label: 'Price for students', demist: DEMIST_PRICE, them: 'Individual plans from £12 a month, with a 30-day free trial and no payment details needed. Also sold to departments and institutions' },
      { label: 'Notes written for you', demist: 'Full lecture notes from the transcript, in sections with headings. Deadlines and exam hints quoted in the lecturer\'s words. 3 lectures a month free, every lecture on Pro', them: 'Structured summaries linked to moments in the recording, at the click of a button' },
      { label: 'Listen back', demist: 'Windows app with Pro: the audio is kept on your computer, and tapping a sentence plays that moment', them: 'Yes, notes are organised against the lecture recording' },
      { label: 'Transcripts', demist: 'Live, as the lecture happens', them: 'Generated after class' },
      { label: 'Live captions', demist: 'The live transcript is shown as the lecturer speaks', them: 'Not available on individual plans' },
      { label: 'Explains terms during the lecture', demist: DEMIST_LIVE, them: 'Not listed' },
      { label: 'Translation', demist: DEMIST_TRANSLATION, them: 'Transcription in multiple languages; translation not listed' },
      { label: 'Quizzes and flashcards', demist: DEMIST_FLASHCARDS, them: 'Multiple-choice "Quiz Me" questions from a recorded class. Flashcards not listed' },
      { label: 'Where audio is processed', demist: DEMIST_AUDIO, them: 'Not stated on its pricing pages' },
    ],
    themBetter: [
      'You want to write and organise your own notes against the lecture audio.',
      'Your university or disability support already gives you a Genio licence.',
      'You take handwritten notes and want them kept with the recording.',
    ],
    faq: [
      { q: 'Is Demist a Genio alternative?', a: 'For many students, yes. Both record your lecture and give you notes afterwards. The difference is during the lecture: Demist shows a live transcript and explains unfamiliar terms as they are said, then writes the notes for you, where Genio is built around organising notes yourself against the recording. Demist is free to start, with Pro at ' + PRO_PRICE_TEXT.yearly + ' a year; Genio individual plans are from £12 a month.' },
      { q: 'Can I use Demist and Genio together?', a: 'Yes. Some students keep Genio for their own notes against the recording and use Demist for explanations of unfamiliar terms while the lecture is happening.' },
      { q: 'Which is cheaper?', a: `Demist is free, with Pro at ${PRO_PRICE_TEXT.monthly} a month or ${PRO_PRICE_TEXT.yearly} a year. Genio lists individual plans from £12 a month, and also sells licences to departments and institutions.` },
      { q: 'Does Demist give live captions?', a: 'Demist shows a live transcript as the lecturer speaks. It is built for following a lecture, not as a certified captioning service.' },
    ],
    sources: [
      { label: 'Genio pricing for individuals', url: 'https://genio.co/pricing/individuals' },
      { label: 'Genio pricing', url: 'https://genio.co/pricing' },
      { label: 'Genio Notes', url: 'https://genio.co/notes' },
    ],
    checkedOn: '2026-11-26',
  },
  {
    slug: 'notebooklm',
    name: 'NotebookLM (Gemini Notebook)',
    title: 'Demist vs NotebookLM (Gemini Notebook) for students',
    description:
      'How Demist and NotebookLM, now called Gemini Notebook, compare for students: explanations during the lecture versus studying from your sources afterwards, flashcards, pricing and limits.',
    verdict:
      'NotebookLM, now called Gemini Notebook, is a free study tool that works from sources you give it, such as PDFs, websites, YouTube videos and audio, including lectures recorded with its mobile app. It turns them into audio and video overviews, quizzes and flashcards. Demist works while the lecture is happening: it listens live and explains unfamiliar terms as they are said. They fit together: Demist to follow the lecture, Gemini Notebook to study from it and your readings afterwards.',
    rows: [
      { label: 'Price for students', demist: DEMIST_PRICE, them: 'Free, with daily limits. Some students can claim a free Google subscription for higher limits, until 31 December 2026' },
      { label: 'Free plan limits', demist: 'Unlimited recording in the Windows and iPhone apps; 3 recordings of up to 10 minutes in the browser. 3 days of lecture history', them: 'Up to 100 notebooks of up to 50 sources each, 50 chat queries a day, and up to 10 quizzes or flashcard sets a day' },
      { label: 'Explains terms during the lecture', demist: DEMIST_LIVE, them: 'Not described. Its mobile app can record a lecture to use as a source afterwards' },
      { label: 'What it works from', demist: 'A live lecture (microphone, a browser tab, or system audio in the Windows app), or an uploaded recording, slides or transcript', them: 'PDFs, websites, YouTube videos, audio files, Google Docs and Google Slides' },
      { label: 'Flashcards and quizzes', demist: DEMIST_FLASHCARDS, them: 'Yes, generated from your sources, with adjustable topic, difficulty and number' },
      { label: 'Overviews', demist: 'Full written notes from each lecture\'s transcript', them: 'Audio overviews and short video overviews of your sources' },
      { label: 'Where audio is processed', demist: DEMIST_AUDIO, them: 'Not stated on the pages checked' },
    ],
    themBetter: [
      'You are studying from readings, papers and slides rather than a live lecture.',
      'You want to ask questions across many sources at once.',
      'You want audio or video overviews of your material.',
    ],
    faq: [
      { q: 'Is NotebookLM the same as Gemini Notebook?', a: 'Yes. Google has renamed NotebookLM to Gemini Notebook.' },
      { q: 'Can Gemini Notebook explain a lecture while it is happening?', a: 'Its mobile app can record a lecture so you can study from it afterwards. Explaining terms live, while the lecturer is talking, is what Demist is built for.' },
      { q: 'Should I use both?', a: 'They work well together: Demist during the lecture, so you do not lose the thread, and Gemini Notebook afterwards, to study from the lecture and your readings.' },
    ],
    sources: [
      { label: 'Google for Education: Gemini Notebook', url: 'https://edu.google.com/intl/ALL_us/ai-gemini-notebook/' },
      { label: 'Google blog: new Gemini Notebook study tools, September 2026', url: 'https://blog.google/innovation-and-ai/products/gemini-notebook/new-study-tools-september-2026/' },
      { label: 'Gemini Notebook help: adding sources', url: 'https://support.google.com/notebooklm/answer/16164461' },
      { label: 'Gemini Notebook help: flashcards and quizzes', url: 'https://support.google.com/gemininotebook/answer/16958963?hl=en' },
    ],
    checkedOn: '2026-09-25',
  },
  {
    slug: 'windows-live-captions',
    name: 'Windows Live Captions',
    title: 'Demist vs Windows Live Captions for university lectures',
    description:
      'How Demist and the Live Captions built into Windows 11 compare for lectures: saved transcripts, explanations of unfamiliar words, flashcards, translation and offline use.',
    verdict:
      'Live Captions is built into Windows 11 and puts captions on screen for any audio, on your own device, even with no internet connection, but it does not keep them. Demist is for learning from a lecture: it keeps the transcript, explains unfamiliar words while the lecturer is talking, and builds a glossary and flashcards. If you only need captions in the moment, Live Captions may be all you need. If you want something to go back to and revise from, Demist does that.',
    rows: [
      { label: 'Price for students', demist: DEMIST_PRICE, them: 'Built into Windows 11. Microsoft\'s page does not mention a charge' },
      { label: 'Where it runs', demist: 'Windows app, iPhone app, and in the browser', them: 'Windows 11, version 22H2 and later' },
      { label: 'Live text on screen', demist: 'Yes', them: 'Yes' },
      { label: 'Keeps a transcript afterwards', demist: 'Yes, with lecture notes and a glossary', them: 'No. Microsoft says generated captions are not stored anywhere on the device or the cloud' },
      { label: 'Explains terms during the lecture', demist: DEMIST_LIVE, them: 'Not listed' },
      { label: 'Flashcards', demist: DEMIST_FLASHCARDS, them: 'Not listed' },
      { label: 'Translation', demist: 'The transcript and explanations can be translated into Mandarin, Arabic, Hindi, Spanish or French', them: 'On Copilot+ PCs only, into English or Chinese (Simplified)' },
      { label: 'Languages it can transcribe', demist: 'Windows app: lectures in English. The browser version handles other languages too', them: '21 languages listed' },
      { label: 'Works with no internet', demist: 'No. The Windows app needs a connection to start', them: 'Yes, Microsoft says captions can be provided when disconnected from the internet' },
      { label: 'Where audio is processed', demist: DEMIST_AUDIO, them: 'On your device, according to Microsoft' },
    ],
    themBetter: [
      'You only need captions in the moment, and do not want to keep anything.',
      'You want captions over any app with nothing to install and no account.',
      'You have no reliable internet connection.',
      'Your lectures are in a language other than English and you want everything on your own device.',
    ],
    faq: [
      { q: 'Is Windows Live Captions enough for lectures?', a: 'It depends what you need. For captions on screen in the moment, it may well be. It does not keep the captions, so it will not give you a transcript, a glossary or anything to revise from, and it does not explain unfamiliar words. Demist does those things.' },
      { q: 'Can I use both?', a: 'Yes. They do different jobs, and nothing stops you having captions on screen while Demist builds your notes.' },
      { q: 'Which is more private?', a: 'Both process live audio on your own computer: Live Captions always, and Demist in its Windows app. The browser version of Demist sends audio to Demist\'s server to be transcribed.' },
    ],
    sources: [{ label: 'Microsoft Support: Use live captions to better understand audio', url: 'https://support.microsoft.com/en-us/windows/use-live-captions-to-better-understand-audio-b52da59c-14b8-4031-aeeb-f6a47e6055df' }],
    checkedOn: '2026-11-04',
  },
  {
    slug: 'turbolearn',
    name: 'Turbolearn',
    title: 'Demist vs Turbolearn (turbo.ai) for university lectures',
    description:
      'How Demist and Turbolearn compare for students: help during the lecture, notes, flashcards, quizzes, devices and price.',
    verdict:
      'Turbolearn turns lectures, PDFs and videos into notes, quizzes, flashcards and podcasts to study from afterwards. Demist starts earlier: it writes the lecture down live and explains unfamiliar terms on screen while the lecturer is still talking, then writes notes and builds flashcards. If your problem is revising from a pile of material, Turbolearn suits you. If your problem is losing the thread in the lecture itself, Demist does.',
    rows: [
      { label: 'Price for students', demist: DEMIST_PRICE, them: 'Free tier with note generation, flashcards and quizzes. Paid upgrade for unlimited features; no price on the page we read' },
      { label: 'Explains terms during the lecture', demist: DEMIST_LIVE, them: 'Not listed' },
      { label: 'Notes written for you', demist: 'Full lecture notes from the transcript. 3 lectures a month free, every lecture on Pro', them: 'Yes, with an editor for changing them' },
      { label: 'Study material from', demist: 'Live lectures, recordings, slides (PPTX), documents (DOCX) and transcripts', them: 'Lectures, PDFs, YouTube videos and your own notes' },
      { label: 'Flashcards', demist: DEMIST_FLASHCARDS, them: 'Yes' },
      { label: 'Quizzes and podcasts', demist: 'A quiz from your own words. No podcasts', them: 'Quizzes and podcasts' },
      { label: 'Where it runs', demist: 'Windows app, iPhone app, and in the browser', them: 'Web, tablet and mobile' },
      { label: 'Where audio is processed', demist: DEMIST_AUDIO, them: 'Not stated on the page we read' },
    ],
    themBetter: [
      'You mostly study from PDFs and YouTube videos rather than live lectures.',
      'You want podcasts, or ready-made AP study guides.',
      'You want to write in shared documents with classmates.',
      'You use an Android phone and want an app for it.',
    ],
    faq: [
      { q: 'Is Demist a Turbolearn alternative?', a: 'For lectures, yes. Both give you notes and flashcards. Demist also helps during the lecture, with a live transcript and explanations of unfamiliar terms as they are said. Turbolearn covers more kinds of study material, such as PDFs and YouTube videos.' },
      { q: 'Can Demist make flashcards from a lecture I have already recorded?', a: 'Yes. Upload the recording, or play it in a browser tab, and Demist picks out the terms, explains them and makes flashcards.' },
    ],
    sources: [{ label: 'Turbolearn home page and questions', url: 'https://www.turbo.ai/' }],
    checkedOn: '2026-12-15',
  },
  {
    slug: 'coconote',
    name: 'Coconote',
    title: 'Demist vs Coconote for university lectures',
    description:
      'How Demist and Coconote compare for students: live explanations, notes, flashcards, languages, devices and price.',
    verdict:
      'Coconote records or imports almost anything and gives you notes, quizzes, flashcards and podcasts in seconds. Demist is built for the lecture itself: it shows what the lecturer is saying and explains unfamiliar terms on screen while they talk, then writes notes and builds flashcards. If you want quick notes from many kinds of source on your phone, Coconote suits you. If you want to understand the lecture as it happens, Demist does.',
    rows: [
      { label: 'Price for students', demist: DEMIST_PRICE, them: 'Free to download and start. An Unlimited Pass adds unlimited notes; no price on its home page' },
      { label: 'Explains terms during the lecture', demist: DEMIST_LIVE, them: 'Not listed' },
      { label: 'Notes written for you', demist: 'Full lecture notes from the transcript. 3 lectures a month free, every lecture on Pro', them: 'Yes, with the transcript' },
      { label: 'Study material from', demist: 'Live lectures, recordings, slides (PPTX), documents (DOCX) and transcripts', them: 'Lectures, PDFs, documents, videos and links' },
      { label: 'Flashcards', demist: DEMIST_FLASHCARDS, them: 'Yes, with quizzes, study games and podcasts' },
      { label: 'Languages', demist: DEMIST_TRANSLATION, them: 'Captures audio or translates in over 100 languages, according to its site' },
      { label: 'Where it runs', demist: 'Windows app, iPhone app, and in the browser', them: 'iPhone, iPad, Apple Watch, Android and web' },
      { label: 'Where audio is processed', demist: DEMIST_AUDIO, them: 'Not stated on its home page' },
    ],
    themBetter: [
      'You want an app for Android, iPad or Apple Watch.',
      'You need a language Demist does not translate into.',
      'You want podcasts and study games made from your notes.',
    ],
    faq: [
      { q: 'Is Demist a Coconote alternative?', a: 'For lectures, yes. Both write notes and flashcards. The difference is during the lecture: Demist shows a live transcript and explains unfamiliar terms as they are said. Coconote takes more kinds of source and runs on more devices.' },
      { q: 'Which works best on a Windows laptop?', a: 'Demist has a Windows app that transcribes live lectures on your own computer. Coconote works in the browser on a computer.' },
    ],
    sources: [{ label: 'Coconote home page and questions', url: 'https://coconote.app/' }],
    checkedOn: '2026-12-15',
  },
  {
    slug: 'jamworks',
    name: 'Jamworks',
    title: 'Demist vs Jamworks for university lectures',
    description:
      'How Demist and Jamworks compare for students: live captions and explanations, notes, flashcards and price.',
    verdict:
      'Jamworks records lectures, gives you captions and a transcript, and improves the rough notes you type in class. Demist explains unfamiliar terms on screen while the lecturer is still talking and writes the notes for you afterwards, so you do not have to type any. If your university already gives you Jamworks, or you like to write your own notes first, it suits you. If unfamiliar vocabulary is what loses you, or you want a free plan, Demist does.',
    rows: [
      { label: 'Price for students', demist: DEMIST_PRICE, them: '£14.99 a month on its student pricing page, with a saving for paying yearly. 14-day free trial, payment details required' },
      { label: 'Free plan', demist: 'Yes. Unlimited recording in the Windows and iPhone apps; 3 recordings of up to 10 minutes in the browser. 3 days of lecture history', them: 'Not listed, only the free trial' },
      { label: 'Live captions', demist: 'A live transcript is shown as the lecturer speaks', them: 'Yes' },
      { label: 'Explains terms during the lecture', demist: DEMIST_LIVE, them: 'Not listed. A tutor answers questions about your lectures' },
      { label: 'Notes', demist: 'Full lecture notes written from the transcript', them: 'Improves the notes you type in class, and lists key points' },
      { label: 'Flashcards', demist: DEMIST_FLASHCARDS, them: 'Yes, linked to highlights from your lectures' },
      { label: 'Translation', demist: DEMIST_TRANSLATION, them: 'Yes' },
      { label: 'Where audio is processed', demist: DEMIST_AUDIO, them: 'Not stated on the pages we read' },
    ],
    themBetter: [
      'Your university or disability support already gives you a Jamworks licence.',
      'You like to type your own notes in class and have them improved.',
      'Your subject is full of equations: Jamworks lists proper notation for them.',
      'You use an Android phone and want an app for it.',
    ],
    faq: [
      { q: 'Is there a free alternative to Jamworks?', a: `Demist has a free plan with live transcripts, explanations of unfamiliar terms and flashcards, and full notes for 3 lectures a month. Pro is ${PRO_PRICE_TEXT.monthly} a month or ${PRO_PRICE_TEXT.yearly} a year. Jamworks lists a 14-day free trial and a student price of £14.99 a month.` },
      { q: 'Can I get either through Disabled Students\' Allowance?', a: 'Demist is not a DSA approved supplier. For Jamworks, ask your needs assessor or university disability service.' },
    ],
    sources: [
      { label: 'Jamworks student pricing', url: 'https://www.jamworks.com/pricing' },
      { label: 'Jamworks for students', url: 'https://www.jamworks.com/students' },
    ],
    checkedOn: '2026-12-15',
  },
  {
    slug: 'clearly',
    name: 'Clearly',
    title: 'Demist vs Clearly for lectures in English',
    description:
      'How Demist and Clearly compare for international students: live translation, explanations of difficult words, devices, offline use and price.',
    verdict:
      'Clearly is an iPhone and iPad app that shows a live translation under the transcript, in a choice of over 75 languages. Demist explains what difficult words mean while the lecturer is talking, and runs on a Windows laptop, an iPhone or in the browser. If you want to read the whole lecture in your own language on an Apple device, Clearly suits you. If you can follow the English but lose the thread on subject vocabulary, or you take a Windows laptop to class, Demist does.',
    rows: [
      { label: 'Price', demist: DEMIST_PRICE, them: 'Free: 180 minutes in total, once. Pro is $5.99 a week or $49.99 a year for 6,000 minutes a month' },
      { label: 'Where it runs', demist: 'Windows app, iPhone app (iOS 16.4 or later), and in the browser', them: 'iPhone and iPad with iOS or iPadOS 26 or later, and compatible Macs' },
      { label: 'Explains terms during the lecture', demist: DEMIST_LIVE, them: 'Not listed. You can ask questions about your notes afterwards' },
      { label: 'Live translation', demist: 'The transcript and explanations can be translated into Mandarin, Arabic, Hindi, Spanish or French. Not yet in the iPhone app', them: 'Over 75 languages, shown under each sentence. Spoken translation on its Max plan' },
      { label: 'Flashcards', demist: DEMIST_FLASHCARDS, them: 'Not listed' },
      { label: 'Works with no internet', demist: 'No. The Windows app needs a connection to start', them: 'Transcription and text translation, once languages are downloaded' },
      { label: 'Where audio is processed', demist: DEMIST_AUDIO, them: 'Online features send audio and text to processing services, primarily OpenAI, according to Clearly' },
    ],
    themBetter: [
      'You want every sentence translated into a language Demist does not cover.',
      'You study on an iPad and write on PDFs.',
      'You need transcription with no internet connection.',
    ],
    faq: [
      { q: 'Is there something like Clearly for Windows?', a: 'Demist has a free Windows app. It shows a live transcript, explains difficult words as they are said, and can translate into Mandarin, Arabic, Hindi, Spanish or French. Clearly lists iPhone, iPad and compatible Macs.' },
      { q: 'Should I translate the whole lecture or just the hard words?', a: 'It depends on your English. If most sentences are hard to follow, a full translation helps more. If you follow the sentences but not the subject vocabulary, short explanations in plain English are quicker to read and teach you the words your exam will use.' },
    ],
    sources: [{ label: 'Clearly home page, plans and questions', url: 'https://clearlynotes.com/' }],
    checkedOn: '2026-12-15',
  },
  {
    slug: 'wave',
    name: 'Wave',
    title: 'Demist vs Wave for university lectures',
    description:
      'How Demist and Wave compare for students: free limits, live help during the lecture, notes, flashcards, languages, platforms and pricing.',
    verdict:
      'Wave is a recorder for meetings, calls and lectures: you record, and when you stop it transcribes and writes a summary. Demist is built for students in lectures: it writes the lecture down live, explains unfamiliar terms while the lecturer is talking, then writes full notes and builds flashcards. The biggest difference for a student is the free plan. Wave gives 30 minutes a month; Demist has no recording limit in its Windows app. If you record calls and meetings as well as lectures, mostly on an Android phone, Wave suits you. If you want to follow the lecture and revise from it, Demist does.',
    rows: [
      { label: 'Price for students', demist: DEMIST_PRICE, them: 'Free plan. Pro is $15 a month or $80 a year on the web, and $100 a year through the app stores' },
      { label: 'Free plan limits', demist: 'Unlimited recording in the Windows and iPhone apps; 3 recordings of up to 10 minutes in the browser. Full notes for 3 lectures a month. 3 days of lecture history', them: '30 minutes a month' },
      { label: 'Transcript', demist: 'Live, as the lecture happens', them: 'After you stop recording. Optional live captions on iPhone and on Android 13 or later' },
      { label: 'Explains terms during the lecture', demist: DEMIST_LIVE, them: 'Not listed' },
      { label: 'Notes written for you', demist: 'Full lecture notes in sections with headings, with deadlines and exam hints quoted in the lecturer\'s words', them: 'A structured summary, with templates including one for lecture notes' },
      { label: 'Flashcards', demist: DEMIST_FLASHCARDS, them: 'Not listed' },
      { label: 'Languages', demist: 'The browser version handles lectures in dozens of languages. The Windows app understands English lectures only', them: '76 languages, with translation after recording' },
      { label: 'Runs on', demist: 'Windows, iPhone and the browser, with a Mac version in beta', them: 'iPhone, Android and web on the free plan. Pro adds Mac and Windows' },
      { label: 'Where audio is processed', demist: DEMIST_AUDIO, them: 'Not stated on the pages checked. Transcription needs an internet connection' },
    ],
    themBetter: [
      'You record meetings and phone calls as well as lectures.',
      'You use an Android phone. Demist has no Android app.',
      'You want to ask questions across months of recordings, or send notes to tools such as Google Docs and OneNote.',
    ],
    faq: [
      { q: 'Is there a free app like Wave for lectures?', a: 'Demist is free with unlimited recording in its Windows app, where Wave\'s free plan is 30 minutes a month. Demist also explains unfamiliar terms during the lecture and makes flashcards afterwards.' },
      { q: 'Which is cheaper for students?', a: `Demist Pro is ${PRO_PRICE_TEXT.monthly} a month or ${PRO_PRICE_TEXT.yearly} a year. Wave Pro is listed at $15 a month or $80 a year on the web.` },
      { q: 'Do both work in other languages?', a: 'Yes. Wave lists 76 languages. Demist recognises lectures in dozens of languages in the browser, while its Windows app is for lectures in English.' },
    ],
    sources: [
      { label: 'Wave pricing', url: 'https://wave.co/pricing' },
      { label: 'Wave for lectures', url: 'https://wave.co/use-cases/lecture-recording-app-for-students' },
      { label: 'Wave', url: 'https://wave.co/' },
    ],
    checkedOn: '2026-12-16',
  },
]

export function getComparePage(slug: string): ComparePage | undefined {
  return COMPARE_PAGES.find(p => p.slug === slug)
}
