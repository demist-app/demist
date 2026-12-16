// "Best lecture apps for ..." roundups at /best/<slug>.
//
// WHY. On 2026-11-27 growth/citations.mjs asked 36 student-style questions to
// a search-enabled assistant: "best X for Y" list pages were the most cited
// kind of page, and almost none named Demist. These pages answer those
// questions the way a fair list would, other tools first where they are the
// better pick, and say plainly that Demist is ours.
//
// RULES FOR EDITING THIS FILE:
// - Every fact about another product comes from that product's own pages,
//   listed in TOOL_SOURCES, read on the date in `checked`. If its page does
//   not say something, we do not say it either.
// - Demist's lines must match the code (lib/pricing.ts, lib/entitlementRules.ts)
//   and the /compare and /for pages.
// - Never mention the iPhone app here (product decision 2026-11-24).
// - Customer-facing copy: never the word "AI", never an em dash, no clinical claims.

import { PRO_PRICE_TEXT } from './pricing'

export interface Pick {
  tool: ToolId
  bestFor: string
  why: string
  watchOut: string
}

export interface BestPage {
  slug: string
  audience: string
  /** Footer link text, for pages that are not "best apps for <audience>". */
  linkText?: string
  /** Day this page's facts were read, when later than BEST_PAGES_REVIEWED. */
  reviewed?: string
  title: string
  description: string
  /** Quotable on its own: the short answer. */
  answer: string
  /** What matters when choosing, for this reader. */
  lookFor: string[]
  picks: Pick[]
  faq: { q: string; a: string }[]
}

export type ToolId = 'demist' | 'otter' | 'genio' | 'notability' | 'livecaptions' | 'livetranscribe' | 'support' | 'turbolearn' | 'coconote' | 'jamworks' | 'clearly' | 'wave' | 'gemininotebook' | 'word'

export const TOOLS: Record<ToolId, { name: string; price: string; runsOn: string; checked: string | null; sources: { label: string; url: string }[] }> = {
  demist: {
    name: 'Demist (ours)',
    price: `Free. Pro is ${PRO_PRICE_TEXT.monthly} a month or ${PRO_PRICE_TEXT.yearly} a year, and new accounts get Pro free for 7 days`,
    runsOn: 'Windows app (Mac in beta), or in the browser',
    checked: null,
    sources: [],
  },
  otter: {
    name: 'Otter',
    price: 'Free Basic plan. Pro is $16.99 a month, or $8.33 a month billed annually, with 20% off for students with a .edu email address',
    runsOn: 'Web, iOS and Android apps',
    checked: '2026-11-27',
    sources: [{ label: 'Otter pricing', url: 'https://otter.ai/pricing' }],
  },
  genio: {
    name: 'Genio Notes',
    price: 'Individual plans from £12 a month, with a 30-day free trial and no payment details needed. Also sold to departments and institutions',
    runsOn: 'Not covered here; see Genio\'s site',
    checked: '2026-11-26',
    sources: [
      { label: 'Genio pricing for individuals', url: 'https://genio.co/pricing/individuals' },
      { label: 'Genio Notes', url: 'https://genio.co/notes' },
      { label: 'Example: University of Wisconsin-Milwaukee provides Genio through its accessibility centre', url: 'https://uwm.edu/accessibility-resource-center/accommodations/academic/genio-notetaking-app/' },
    ],
  },
  notability: {
    name: 'Notability',
    price: 'Free Starter plan with 5 notes. Paid plans listed yearly, in US dollars, from $11.99 (Lite); transcription starts on Plus ($15.99) and is unlimited on Pro ($79.99). Prices on 27 November 2026 may include an offer',
    runsOn: 'Mac, Windows, iPad, iPhone and Android are listed on its site',
    checked: '2026-11-27',
    sources: [{ label: 'Notability pricing', url: 'https://notability.com/pricing' }],
  },
  livecaptions: {
    name: 'Windows Live Captions',
    price: 'Built into Windows 11. Microsoft\'s page does not mention a charge',
    runsOn: 'Windows 11, version 22H2 and later',
    checked: '2026-11-04',
    sources: [{ label: 'Microsoft Support: live captions', url: 'https://support.microsoft.com/en-us/windows/use-live-captions-to-better-understand-audio-b52da59c-14b8-4031-aeeb-f6a47e6055df' }],
  },
  livetranscribe: {
    name: 'Google Live Transcribe',
    price: 'Already installed on Pixel phones and some other Android phones',
    runsOn: 'Android',
    checked: '2026-11-27',
    sources: [{ label: 'Live Transcribe help', url: 'https://support.google.com/accessibility/android/answer/9158064' }],
  },
  turbolearn: {
    name: 'Turbolearn (turbo.ai)',
    price: 'Free tier with notes, flashcards and quizzes, and a paid upgrade. No price on the page we read',
    runsOn: 'Web, tablet and mobile',
    checked: '2026-12-15',
    sources: [{ label: 'Turbolearn', url: 'https://www.turbo.ai/' }],
  },
  coconote: {
    name: 'Coconote',
    price: 'Free to download and start, with a paid Unlimited Pass. No price on its home page',
    runsOn: 'iPhone, iPad, Apple Watch, Android and web',
    checked: '2026-12-15',
    sources: [{ label: 'Coconote', url: 'https://coconote.app/' }],
  },
  jamworks: {
    name: 'Jamworks',
    price: '£14.99 a month on its student pricing page, less if paid yearly, with a 14-day free trial that needs payment details',
    runsOn: 'Mobile and desktop, according to its site',
    checked: '2026-12-15',
    sources: [
      { label: 'Jamworks student pricing', url: 'https://www.jamworks.com/pricing' },
      { label: 'Jamworks for students', url: 'https://www.jamworks.com/students' },
    ],
  },
  clearly: {
    name: 'Clearly',
    price: 'Free for 180 minutes in total. Pro is $5.99 a week or $49.99 a year',
    runsOn: 'iPhone and iPad with iOS or iPadOS 26 or later, and compatible Macs',
    checked: '2026-12-15',
    sources: [{ label: 'Clearly', url: 'https://clearlynotes.com/' }],
  },
  wave: {
    name: 'Wave',
    price: 'Free for 30 minutes a month. Pro is $15 a month or $80 a year on the web, and $100 a year through the app stores',
    runsOn: 'iPhone, Android and web on the free plan. Pro adds Mac and Windows',
    checked: '2026-12-16',
    sources: [
      { label: 'Wave pricing', url: 'https://wave.co/pricing' },
      { label: 'Wave for lectures', url: 'https://wave.co/use-cases/lecture-recording-app-for-students' },
    ],
  },
  gemininotebook: {
    name: 'NotebookLM (Gemini Notebook)',
    price: 'Free, with limits. Google sells higher limits with its subscription plans',
    runsOn: 'In the browser',
    checked: '2026-12-16',
    sources: [
      { label: 'Gemini Notebook plans', url: 'https://support.google.com/notebooklm/answer/16213268' },
      { label: 'Gemini Notebook sources', url: 'https://support.google.com/notebooklm/answer/16215270' },
    ],
  },
  word: {
    name: 'Transcribe in Microsoft Word',
    price: 'Included with a Microsoft 365 subscription, for up to 300 minutes of uploaded audio a month',
    runsOn: 'Word on the web, in Edge or Chrome',
    checked: '2026-12-16',
    sources: [{ label: 'Microsoft Support: transcribe your recordings', url: 'https://support.microsoft.com/en-us/office/transcribe-your-recordings-7fc2efec-245e-45f0-b053-2a97531ecf57' }],
  },
  support: {
    name: 'Your university\'s disability service',
    price: 'Free to students. In the UK, support can be funded through Disabled Students\' Allowance (DSA)',
    runsOn: 'In person, arranged through your university',
    checked: null,
    sources: [{ label: 'GOV.UK: Disabled Students\' Allowance', url: 'https://www.gov.uk/disabled-students-allowance-dsa' }],
  },
}

// Demist's own limits, said the same way on every page.
const DEMIST_LIMITS = 'The Windows app transcribes lectures in English and needs an internet connection to start. It is not a certified captioning service, and explanations are generated automatically, so they can be wrong. Full notes are 3 lectures a month on the free plan, and free recordings in the browser stop at 10 minutes.'

export const BEST_PAGES_REVIEWED = '2026-11-27'

export const BEST_PAGES: BestPage[] = [
  {
    slug: 'lecture-apps-for-adhd',
    audience: 'students with ADHD',
    title: 'Best lecture apps for students with ADHD (2026)',
    description: 'An honest comparison of lecture apps for students with ADHD: live transcripts to catch up from, notes written for you, recordings to listen back to, and what each costs.',
    answer: 'If you lose the thread when your attention drifts, look for an app that keeps a live transcript you can glance back at, so a lapse does not cost you the rest of the lecture. Demist (ours) does that and explains unfamiliar words as they are said. Otter is a strong general transcriber, Genio Notes suits students who like to organise their own notes against the recording, and Notability suits handwritten notes on a tablet.',
    lookFor: [
      'A live transcript, so you can catch up after drifting without waiting for the recording.',
      'Notes written for you, so you are not splitting attention between listening and writing.',
      'A way to mark the moment you got lost and come back to it.',
      'Free limits that cover a whole lecture, not just a short clip.',
    ],
    picks: [
      { tool: 'demist', bestFor: 'Catching up during the lecture and revising after it', why: 'A live transcript keeps the last few minutes on screen, unfamiliar words are explained as they are said, and an I\'m lost button marks the moment you stopped following. Afterwards it writes full lecture notes and flashcards. In the Windows app with Pro, you can tap a sentence to hear that moment again.', watchOut: DEMIST_LIMITS },
      { tool: 'otter', bestFor: 'A full transcript of meetings and long recordings', why: 'Live transcription on its free plan, with speaker identification and apps for iOS and Android.', watchOut: 'The free plan caps each conversation at 30 minutes and 300 minutes a month, so most lectures need Pro. Explanations of terms and flashcards are not listed.' },
      { tool: 'genio', bestFor: 'Organising your own notes against the lecture audio', why: 'Notes are organised against the recording, with summaries linked to moments in it and multiple-choice Quiz Me questions. Many universities provide it through disability support.', watchOut: 'Transcripts are generated after class, and live captions are not available on individual plans.' },
      { tool: 'notability', bestFor: 'Handwritten notes on a tablet while recording', why: 'Records lectures while you take notes. Paid plans add transcription, summaries, quizzes and flashcards.', watchOut: 'Transcription is limited on Plus and unlimited only on Pro. The free plan is 5 notes.' },
    ],
    faq: [
      { q: 'What is the best lecture app for students with ADHD?', a: 'It depends on what goes wrong. If you lose the thread during lectures, an app with a live transcript you can read back, such as Demist (ours), helps you recover in the moment. If you prefer writing and organising your own notes against a recording, Genio Notes or Notability suit that better.' },
      { q: 'Is there a free lecture app for ADHD?', a: 'Demist is free, with unlimited recording in its Windows app and full notes for 3 lectures a month. Otter has a free plan, but it stops each recording at 30 minutes. Windows Live Captions is built into Windows 11 but does not keep anything.' },
      { q: 'Do I need a diagnosis to use these?', a: 'No. Any student can use them. A diagnosis can matter for getting support funded through your university or, in the UK, Disabled Students\' Allowance.' },
    ],
  },
  {
    slug: 'lecture-apps-for-dyslexia',
    audience: 'students with dyslexia',
    title: 'Best lecture apps for students with dyslexia (2026)',
    description: 'Lecture apps for dyslexic students compared: notes written for you, listening back, readable layouts and what each one costs.',
    answer: 'For dyslexic students the useful lecture apps are the ones that cut down on writing while listening and on reading long transcripts afterwards. Demist (ours) writes notes for you, explains difficult words as they are said and can read text aloud. Genio Notes suits students who want to build their own notes against the recording, and Notability suits handwriting on a tablet.',
    lookFor: [
      'Notes written for you, so you are not writing while listening.',
      'A way to listen back to one moment instead of a whole recording.',
      'Text you can make readable: font, spacing and read aloud.',
      'Plain explanations of new vocabulary.',
    ],
    picks: [
      { tool: 'demist', bestFor: 'Notes written for you, with difficult words explained', why: 'Writes the lecture down live, explains unfamiliar words on screen, and afterwards writes full notes in sections. You can change the font and line spacing and have text read aloud. In the Windows app with Pro, tap a sentence to hear that moment again.', watchOut: DEMIST_LIMITS },
      { tool: 'genio', bestFor: 'Building your own notes against the recording', why: 'Notes are organised against the lecture audio, with summaries linked to moments in it. Many universities provide it through their disability service.', watchOut: 'Transcripts come after class rather than live. Individual plans are from £12 a month.' },
      { tool: 'notability', bestFor: 'Handwriting with the recording alongside', why: 'Records lectures while you take notes, and paid plans add transcription and summaries.', watchOut: 'Transcription needs a paid plan, and is limited on Plus.' },
      { tool: 'otter', bestFor: 'A searchable transcript of everything', why: 'Live transcription with speaker identification on its free plan.', watchOut: 'Free recordings stop at 30 minutes. A full transcript is a lot of reading, and notes or explanations for students are not listed.' },
    ],
    faq: [
      { q: 'What is the best note-taking app for dyslexic students?', a: 'One that writes the notes for you and keeps the recording close by. Demist (ours) writes notes from a live transcript and explains difficult words; Genio Notes suits students who want to organise their own notes against the audio.' },
      { q: 'Can I get lecture software through DSA?', a: 'In the UK, a DSA needs assessment can recommend software and equipment, supplied through the student finance process. Ask your university\'s disability service what they recommend.' },
    ],
  },
  {
    slug: 'lecture-apps-for-deaf-students',
    audience: 'deaf and hard of hearing students',
    title: 'Best lecture captioning apps for deaf and hard of hearing students (2026)',
    description: 'Free and paid ways to follow lectures as a deaf or hard of hearing student: live captions, transcripts you can keep, and when to ask for human captioning.',
    answer: 'If you rely on captions to follow a lecture, start with your university\'s disability service: human captioners and note-takers are more accurate than any app. For everyday captions, Windows Live Captions is built into Windows 11 and Google Live Transcribe is on many Android phones, both free. Demist (ours) and Otter keep the transcript afterwards, and Demist also explains unfamiliar words as they appear.',
    lookFor: [
      'Accuracy you can rely on. Automatic captions make mistakes, especially with names and technical terms.',
      'Whether the transcript is kept, so you can check what you missed.',
      'Works with no internet, if your lecture rooms have poor signal.',
    ],
    picks: [
      { tool: 'support', bestFor: 'Accuracy when you depend on it', why: 'Human captioners, speech-to-text reporters and note-takers can be arranged through your university, and in the UK funded through DSA.', watchOut: 'Needs arranging in advance, so ask early in term.' },
      { tool: 'livecaptions', bestFor: 'Free captions on a Windows laptop, even offline', why: 'Captions any audio on screen, on your own device, and Microsoft says it works when disconnected from the internet.', watchOut: 'Captions are not stored anywhere, so nothing is left to revise from.' },
      { tool: 'livetranscribe', bestFor: 'Free captions on an Android phone', why: 'Already installed on Pixel and some other Android phones, with offline languages on many of them.', watchOut: 'Transcription history is kept for up to three days, then deleted.' },
      { tool: 'demist', bestFor: 'A kept transcript with new words explained', why: 'Shows a live transcript, explains unfamiliar terms on screen as they are said, and keeps the transcript with notes and a glossary to revise from.', watchOut: DEMIST_LIMITS },
      { tool: 'otter', bestFor: 'A kept transcript of meetings and seminars', why: 'Live transcription with speaker identification on its free plan.', watchOut: 'Free recordings stop at 30 minutes and 300 minutes a month.' },
    ],
    faq: [
      { q: 'Are lecture captioning apps accurate enough to rely on?', a: 'Not always. Automatic captions mishear names, numbers and technical words. If you depend on captions, ask your university for human captioning and use apps alongside it.' },
      { q: 'What free captioning can I use in lectures?', a: 'Windows Live Captions on Windows 11 and Google Live Transcribe on many Android phones are free. Demist is free to start and keeps the transcript afterwards.' },
    ],
  },
  {
    slug: 'lecture-apps-for-international-students',
    audience: 'international students',
    title: 'Best lecture apps for international students and English learners (2026)',
    description: 'Lecture apps compared for students whose first language is not English: live transcripts, explanations of difficult words, translation and price.',
    answer: 'If English is not your first language, the most useful lecture apps let you read what the lecturer says as they say it and explain difficult words in plain English. Demist (ours) does both and can translate the transcript and explanations into Mandarin, Arabic, Hindi, Spanish or French. Windows Live Captions is free and built in, and Otter keeps a transcript in several languages.',
    lookFor: [
      'A live transcript, so fast speech and accents are easier to follow.',
      'Plain explanations of subject vocabulary, not just a translation.',
      'Translation into your language when you need it.',
    ],
    picks: [
      { tool: 'demist', bestFor: 'Understanding difficult words while the lecturer talks', why: 'A live transcript, plain-English explanations of unfamiliar words as they are said, and translation of the transcript and explanations into Mandarin, Arabic, Hindi, Spanish or French. Afterwards it writes notes and flashcards.', watchOut: DEMIST_LIMITS },
      { tool: 'livecaptions', bestFor: 'Free live captions on Windows 11', why: 'Captions any audio on your own device, and lists 21 languages.', watchOut: 'Nothing is kept afterwards. Translation is only on Copilot+ PCs, into English or Chinese (Simplified).' },
      { tool: 'otter', bestFor: 'A kept transcript in several languages', why: 'Transcribes English, Spanish, French, German, Japanese and Chinese, with live transcription on the free plan.', watchOut: 'Free recordings stop at 30 minutes. Translation and explanations of terms are not listed.' },
    ],
    faq: [
      { q: 'Is there an app that translates lectures live?', a: 'Demist (ours) shows a live transcript and can translate it and its explanations into Mandarin, Arabic, Hindi, Spanish or French. Windows Live Captions translates into English or Chinese on Copilot+ PCs only.' },
      { q: 'What app explains difficult words in lectures?', a: 'Demist explains unfamiliar words on screen in plain English as the lecturer says them, and keeps them in a glossary with flashcards.' },
    ],
  },
  {
    slug: 'otter-alternatives-for-lectures',
    audience: 'students leaving Otter',
    linkText: 'Otter alternatives',
    reviewed: '2026-12-15',
    title: 'Otter alternatives for lectures (2026)',
    description: 'Alternatives to Otter for students recording lectures, with free limits, prices and what each one is best at.',
    answer: 'Otter is a general transcription and meeting-notes tool, and its free plan stops each recording at 30 minutes, which is shorter than most lectures. For lectures, Demist (ours) records without a limit in its free Windows app and explains unfamiliar terms while the lecturer talks. Genio Notes and Jamworks suit students who write their own notes, and Turbolearn and Coconote suit revising from many kinds of material.',
    lookFor: [
      'A free limit longer than one lecture.',
      'Notes and flashcards, not only a transcript to read through.',
      'Help with subject vocabulary, which meeting tools are not built for.',
      'Where your audio goes, if your lecturer or university asks.',
    ],
    picks: [
      { tool: 'demist', bestFor: 'Understanding the lecture while it happens', why: 'A live transcript with unfamiliar terms explained on screen as they are said, then full notes and flashcards. The Windows app transcribes live lectures on your own computer, with no limit on recording.', watchOut: DEMIST_LIMITS },
      { tool: 'genio', bestFor: 'Organising your own notes against the recording', why: 'Notes are arranged against the lecture audio, with summaries linked to moments in it. Many universities provide it through disability support.', watchOut: 'Transcripts are generated after class. There is a free trial, but individual plans are paid.' },
      { tool: 'jamworks', bestFor: 'Improving notes you type in class', why: 'Records lectures, with live captions, a transcript, key points and flashcards, and suggests improvements to your own notes.', watchOut: 'No free plan is listed, and the trial asks for payment details.' },
      { tool: 'turbolearn', bestFor: 'Revising from lectures, PDFs and videos together', why: 'Makes notes, quizzes, flashcards and podcasts from uploads and recordings.', watchOut: 'Explanations during the lecture are not listed.' },
      { tool: 'coconote', bestFor: 'Quick notes on a phone, including Android', why: 'Records or imports lectures, documents and videos, and gives you notes, quizzes and flashcards.', watchOut: 'Explanations during the lecture are not listed.' },
      { tool: 'livecaptions', bestFor: 'Free captions with nothing to install', why: 'Built into Windows 11 and works on your own device.', watchOut: 'Captions are not stored, so there is nothing to revise from.' },
    ],
    faq: [
      { q: 'What is the best free alternative to Otter for lectures?', a: 'On a Windows laptop, Demist (ours) is free with no recording limit in its app, keeps the transcript and explains unfamiliar terms. Windows Live Captions is free too, but keeps nothing. Turbolearn and Coconote can be started free, with paid upgrades.' },
      { q: 'When should I stay with Otter?', a: 'If you mainly record meetings, share transcripts with a team, or already pay for Pro, Otter is a good fit.' },
    ],
  },
  {
    slug: 'genio-alternatives-for-students',
    audience: 'students comparing Genio',
    linkText: 'Genio alternatives',
    reviewed: '2026-12-15',
    title: 'Genio Notes alternatives for students (2026)',
    description: 'Alternatives to Genio Notes for students without a university licence: free plans, prices, live transcripts and notes compared.',
    answer: 'If your university gives you Genio Notes, use it: it is well suited to building your own notes against a recording. If you are paying yourself, Demist (ours) has a free plan, writes the notes for you and shows a live transcript with unfamiliar terms explained during the lecture. Jamworks is another tool that works from the notes you type yourself, and Notability suits handwriting.',
    lookFor: [
      'Whether your university or disability service already provides a tool free to you. Ask them first.',
      'Whether you want to write notes yourself or have them written for you.',
      'Whether you need text during the lecture, or only afterwards.',
    ],
    picks: [
      { tool: 'demist', bestFor: 'Notes written for you, and help during the lecture', why: 'Shows a live transcript, explains unfamiliar terms as they are said, then writes full notes in sections and builds flashcards. You can mark the moment you got lost and go back to it.', watchOut: DEMIST_LIMITS },
      { tool: 'jamworks', bestFor: 'Improving your own typed notes', why: 'Lecture recording, live captions, transcript, key points and flashcards, plus screen reader support.', watchOut: 'No free plan is listed, and the trial asks for payment details.' },
      { tool: 'notability', bestFor: 'Handwritten notes with the recording alongside', why: 'Records lectures while you write. Paid plans add transcription, summaries, quizzes and flashcards.', watchOut: 'The free plan is 5 notes, and transcription needs a paid plan.' },
      { tool: 'otter', bestFor: 'A plain transcript', why: 'Live transcription with speaker identification on its free plan.', watchOut: 'Free recordings stop at 30 minutes. Explanations of terms and flashcards are not listed.' },
    ],
    faq: [
      { q: 'Is there a free alternative to Genio Notes?', a: 'Demist (ours) has a free plan with unlimited recording in its Windows app and full notes for 3 lectures a month. Genio lists a 30-day free trial, then individual plans from £12 a month.' },
      { q: 'Can I get Genio or Demist through DSA?', a: 'Demist is not a DSA approved supplier. If you are entitled to Disabled Students\' Allowance, your needs assessor can tell you which note-taking tools can be funded.' },
    ],
  },
  {
    slug: 'private-lecture-transcription',
    audience: 'students who want recordings kept private',
    linkText: 'Private lecture transcription',
    reviewed: '2026-12-15',
    title: 'Lecture transcription that stays on your own computer (2026)',
    description: 'Lecture apps that transcribe on your own device instead of uploading the audio: what stays local, what does not, and which work with no internet.',
    answer: 'A few apps turn speech into text on your own device, so the lecture audio is never uploaded. On Windows, Demist (ours) transcribes live lectures on your computer and keeps the transcript, notes and explanations; Windows Live Captions is also on-device and works offline, but keeps nothing. On iPhone and iPad, Clearly can transcribe offline once its languages are downloaded.',
    lookFor: [
      'Whether the audio itself is uploaded, not only whether it is described as secure.',
      'Whether it works with no internet at all, or only keeps the audio local.',
      'What happens to imported recordings, which can be treated differently from live ones.',
      'Your university\'s recording policy, and your lecturer\'s permission.',
    ],
    picks: [
      { tool: 'demist', bestFor: 'Private transcripts you can revise from, on Windows', why: 'In the Windows app, live lectures are transcribed and explained by software on your own computer, so the audio is never uploaded. It is free, with no limit on recording, and it writes notes and flashcards.', watchOut: 'It needs an internet connection to start, so it is private but not fully offline. Imported recordings, and recording in the browser, are transcribed on our server. Glossary, flashcards and history sync to your account. The Windows app transcribes lectures in English.' },
      { tool: 'livecaptions', bestFor: 'Captions with no internet at all', why: 'Runs on your own device, lists 21 languages, and Microsoft says it works when disconnected from the internet.', watchOut: 'Captions are not stored anywhere, so nothing is left to revise from.' },
      { tool: 'clearly', bestFor: 'Offline transcription on iPhone and iPad', why: 'Download the language before class and it can transcribe and translate text offline.', watchOut: 'Summaries, questions and spoken translation need the internet, and Clearly says online features send audio and text to processing services.' },
    ],
    faq: [
      { q: 'Which lecture app does not upload my audio?', a: 'The Demist (ours) Windows app transcribes live lectures on your own computer, so their audio is never uploaded. Windows Live Captions also works on your device but does not keep the text. Demist in the browser, and imported recordings, do use our server.' },
      { q: 'Can I transcribe lectures with no internet?', a: 'Windows Live Captions can, and Clearly can on iPhone and iPad once languages are downloaded. Demist needs a connection to start.' },
    ],
  },
  {
    slug: 'apps-that-make-lecture-notes',
    audience: 'students who want notes made for them',
    linkText: 'Apps that make lecture notes for you',
    reviewed: '2026-12-16',
    title: 'Apps that make lecture notes for you (2026)',
    description: 'Apps that listen to a lecture and write the notes: which work while the lecturer talks, which work from a recording, and how many lectures each gives you free.',
    answer: 'If you want notes made for you while you sit in the lecture, Demist (ours) writes the lecture down live, explains difficult words as they are said, and writes full notes when it ends. It is free for 3 sets of full notes a month, with no limit on recording in its Windows app. Turbolearn and Coconote suit making notes from recordings, PDFs and videos you already have, Wave suits recording on a phone, and NotebookLM suits studying from several sources at once.',
    lookFor: [
      'Whether the free plan covers a whole lecture. Some stop at 30 minutes, or give 30 minutes a month.',
      'Whether it works live in the room, or only from a recording you upload afterwards.',
      'Notes in sections you can revise from, not one short summary.',
      'A transcript kept beside the notes, so you can check anything that looks wrong.',
    ],
    picks: [
      { tool: 'demist', bestFor: 'Notes made for you from a live lecture, with help during it', why: 'Writes the lecture down as it happens and explains unfamiliar words on screen. When it ends you get notes in sections with headings, with deadlines and exam hints quoted in the lecturer\'s own words, plus flashcards. It can also listen to a video or recorded lecture playing on your computer.', watchOut: DEMIST_LIMITS },
      { tool: 'turbolearn', bestFor: 'Notes from lectures, PDFs and videos together', why: 'Makes notes, quizzes, flashcards and podcasts from uploads and recordings.', watchOut: 'Explanations during the lecture are not listed.' },
      { tool: 'coconote', bestFor: 'Quick notes on a phone, including Android', why: 'Records or imports lectures, documents and videos, and gives you notes, quizzes and flashcards.', watchOut: 'Explanations during the lecture are not listed.' },
      { tool: 'wave', bestFor: 'Recording on a phone, for lectures and meetings', why: 'Transcribes after you stop and writes a summary in a style you choose, including one for lectures. You can ask questions across past recordings.', watchOut: 'The free plan is 30 minutes a month, which is less than one lecture. Flashcards are not listed.' },
      { tool: 'gemininotebook', bestFor: 'Studying from recordings and readings side by side', why: 'Takes audio files, PDFs and other sources, up to 50 in each notebook on the free plan, and answers questions from them.', watchOut: 'In the browser you add a recording after the lecture. Each file can be up to 200MB.' },
      { tool: 'genio', bestFor: 'Writing your own notes against the recording', why: 'Notes are organised against the lecture audio, with summaries linked to moments in it.', watchOut: 'Transcripts come after class, and individual plans are paid after a free trial.' },
    ],
    faq: [
      { q: 'What app can make notes for me in lectures?', a: 'Demist (ours) does this live: it writes the lecture down as the lecturer talks, then writes full notes in sections when it ends. Turbolearn, Coconote and Wave make notes from a recording.' },
      { q: 'Is there a free app that makes notes from lectures?', a: 'Demist (ours) makes full notes for 3 lectures a month free, and recording is unlimited in its Windows app. Notes are made from a saved transcript, so it asks first whether you have permission to record. Turbolearn and Coconote can be started free, with paid upgrades. Wave is free for 30 minutes a month.' },
      { q: 'Can an app make notes while I watch a video?', a: 'Yes. Demist can listen to a video or recorded lecture playing in a browser tab, or to any sound on your computer in its Windows app, and writes notes from what is said. It does not see the picture, so diagrams are not included.' },
      { q: 'Are automatic lecture notes accurate?', a: 'They can be wrong, especially with names, numbers and quiet speakers. Demist leaves out points with a number or name that is not in the transcript, but check anything important against your course materials.' },
    ],
  },
  {
    slug: 'free-lecture-transcription-apps',
    audience: 'students who need free transcription',
    linkText: 'Free lecture transcription',
    reviewed: '2026-12-16',
    title: 'Free apps to transcribe lectures, with their real limits (2026)',
    description: 'Free ways to turn a live lecture into text on a laptop or phone, and where each free plan stops: minutes a month, minutes per recording and what is kept.',
    answer: 'For transcribing whole lectures free on a Windows laptop, Demist (ours) has no recording limit in its app, works live, and keeps the text. Otter\'s free plan stops each recording at 30 minutes and gives 300 minutes a month. Windows Live Captions is free and unlimited but saves nothing. If your university gives you Microsoft 365, Word can also transcribe up to 300 minutes of uploaded audio a month.',
    lookFor: [
      'The limit for one recording, not only the monthly total. A lecture is usually 50 minutes or more.',
      'Whether the text is saved, or disappears when you close it.',
      'Whether you see the words live, or wait until after the lecture.',
      'Whether the free plan asks for a card.',
    ],
    picks: [
      { tool: 'demist', bestFor: 'Whole lectures, live, on a Windows laptop', why: 'Recording is free and unlimited in the Windows app, and the speech is turned into text on your own computer. You see the words as they are said, with difficult ones explained, and can get full notes for 3 lectures a month free. No card needed.', watchOut: DEMIST_LIMITS + ' Free accounts keep 3 days of lecture history.' },
      { tool: 'otter', bestFor: 'Short recordings and meetings', why: 'Live transcription on the free plan, with 300 minutes a month.', watchOut: 'Each conversation stops at 30 minutes on the free plan, so a full lecture is cut off.' },
      { tool: 'livecaptions', bestFor: 'Live captions with nothing to install', why: 'Built into Windows 11 and works on your own device, without the internet.', watchOut: 'Captions are not stored, so there is nothing to revise from.' },
      { tool: 'livetranscribe', bestFor: 'Live captions on an Android phone', why: 'Shows speech as text on screen, and is already installed on Pixel and some other Android phones.', watchOut: 'Lecture notes are not listed.' },
      { tool: 'word', bestFor: 'Turning a recording into text, if you have Microsoft 365', why: 'Upload a recording, or record in Word, and get a transcript in more than 80 languages and regional variants.', watchOut: 'It needs a Microsoft 365 subscription, and uploads are limited to 300 minutes a month.' },
      { tool: 'wave', bestFor: 'Trying a phone recorder', why: 'Free on iPhone, Android and the web, with no card to start.', watchOut: 'The free plan is 30 minutes a month in total.' },
    ],
    faq: [
      { q: 'Is there a free app that transcribes lectures with unlimited recording?', a: 'Yes, on Windows. Recording in the Demist (ours) Windows app is free with no time limit, and it transcribes as the lecturer speaks. Windows Live Captions is also free without a limit, but does not save the text.' },
      { q: 'Does Otter transcribe a full lecture for free?', a: 'Not usually. Otter\'s free plan stops each conversation at 30 minutes, and most lectures are longer.' },
      { q: 'Can I transcribe a lecture on my laptop without uploading it?', a: 'On Windows, yes. The Demist app and Windows Live Captions both turn live speech into text on your own computer.' },
    ],
  },
]

export function getBestPage(slug: string): BestPage | undefined {
  return BEST_PAGES.find(p => p.slug === slug)
}
