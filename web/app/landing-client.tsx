'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import { capture } from '@/lib/analytics'
import { FAQ as FAQS } from '@/lib/faq'
import { APP_STORE_URL, MAC_SUPPORT_URL, MS_STORE_URL } from '@/lib/links'
import { detectDesktopPlatform } from '@/lib/platform'
import { isElectronNative } from '@/lib/electronNative'
import { SUBJECT_PAGES } from '@/lib/subjectPages'
import { NEED_PAGES } from '@/lib/needPages'
import { COMPARE_PAGES } from '@/lib/comparePages'
import { BEST_PAGES } from '@/lib/bestPages'
import { TESTIMONIALS } from '@/lib/testimonials'
import { BrandMark, GracefulMindsLogo } from '@/components/BrandMark'
import { LanguageLinks, LanguageMenu } from '@/components/LanguageMenu'
import { SampleLecture } from '@/components/SampleLecture'
import { HeroPreview } from '@/components/landing/HeroPreview'
import { Pricing } from '@/components/landing/Pricing'
import { ThemeToggle } from '@/components/landing/ThemeToggle'
import { AppleIcon, BookIcon, ChevronIcon, HistoryIconFeat, ImportIcon, MicIcon, QuizIconFeat, SummaryIcon, WindowsIcon } from '@/components/landing/icons'

const SPRING = 'cubic-bezier(0.16, 1, 0.3, 1)'
const rise = (delay: number) => ({ animation: `step-fade-up 560ms ${SPRING} ${delay}ms both` })

// Nothing below the first screen waits for a scroll to become visible. It
// used to, which left the page blank for anyone whose browser, reader or link
// preview never fired the animation.

type Device = 'windows' | 'iphone' | 'mac' | 'other'

// The same small example all the way down: heard, written up, revised.
const STAGES = [
  {
    when: 'During the lecture',
    title: 'Hard words are explained as they are said',
    body: 'Press record. The lecture appears as text, and anything unfamiliar gets a plain explanation next to it.',
    Icon: MicIcon,
  },
  {
    when: 'When it ends',
    title: 'Your notes are already written',
    body: 'Headings and points from what was actually said, with deadlines and exam hints in the lecturer’s own words.',
    Icon: SummaryIcon,
  },
  {
    when: 'Before the exam',
    title: 'Your flashcards are ready',
    body: 'Every word it explained becomes a card, and comes back just before you would forget it.',
    Icon: BookIcon,
  },
]

const ALSO = [
  { title: 'Import what you already have', body: 'Recordings, slides and transcripts.', Icon: ImportIcon },
  { title: 'Read it in your language', body: 'Transcript and explanations in Mandarin, Arabic, Hindi, Spanish or French.', Icon: BookIcon },
  { title: 'Quiz yourself', body: 'Multiple choice or recall, then retry only what you missed.', Icon: QuizIconFeat },
  { title: 'Go back to any lecture', body: 'Transcript, notes and words together, on all your devices.', Icon: HistoryIconFeat },
]

const WHO: Record<string, { title: string; body: string }> = {
  'english-as-an-additional-language': { title: 'Studying in English as another language', body: 'Plain explanations and a translation while the lecture is still going.' },
  adhd: { title: 'Students with ADHD', body: 'Lose the thread and it is still on screen, with a button to mark the moment.' },
  dyslexia: { title: 'Students with dyslexia', body: 'Listen instead of writing, with read aloud, easier fonts and tints.' },
  'deaf-and-hard-of-hearing': { title: 'Deaf and hard of hearing students', body: 'Follow along as text. It can mishear, so it does not replace a captioner.' },
}

const FIRST_FAQS = 6

export default function LandingClient() {
  const router = useRouter()
  const [authed, setAuthed] = useState(false)
  // Windows on the server and first paint, because most visitors are, then
  // whatever this device is.
  const [device, setDevice] = useState<Device>('windows')
  const [english, setEnglish] = useState(true)
  const [demo, setDemo] = useState<string | null>(null)
  const [allFaqs, setAllFaqs] = useState(false)
  const [pastHero, setPastHero] = useState(false)
  const heroButtons = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const ua = navigator.userAgent
    // Already inside the Windows app: never offer to install it again.
    const desktop = isElectronNative() ? null : detectDesktopPlatform()
    // An iPad says it is a Mac, but a Mac has no touch screen. The Mac app
    // would not run there.
    const iPad = desktop === 'mac' && navigator.maxTouchPoints > 1
    setDevice(/iPhone|iPod/.test(ua) ? 'iphone' : iPad ? 'other' : desktop ?? 'other')
    setEnglish(/^en\b/i.test(navigator.language || 'en'))
    // getSession() reads the cookie; getUser() can take seconds on a cold start.
    createClient().auth.getSession().then(({ data }) => { if (data.session) setAuthed(true) })
  }, [])

  useEffect(() => {
    const el = heroButtons.current
    if (!el) return
    const obs = new IntersectionObserver(([e]) => setPastHero(!e.isIntersecting && e.boundingClientRect.top < 0))
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  // The app comes first on Windows (owner decision 2026-12-24) and iPhone
  // (2026-12-26): recording there costs nothing per hour and has no limit.
  // The Windows app understands English only, so another browser language
  // starts in the browser there, as does every other device. The Mac build is an unsigned beta, so it
  // stays a link further down rather than the main button.
  const app = authed ? null : device === 'iphone' || (device === 'windows' && english) ? device : null
  const label = authed ? 'Open Demist' : app === 'windows' ? 'Get the free Windows app' : app === 'iphone' ? 'Get the free iPhone app' : 'Start free in your browser'

  const openBrowser = useCallback(() => {
    capture('get_started_clicked')
    router.push(authed ? '/dashboard' : '/login')
  }, [authed, router])

  const start = (placement: string) => {
    if (!app) return openBrowser()
    capture(app === 'windows' ? 'ms_store_clicked' : 'app_store_clicked', { placement })
    // On the phone, leaving this tab is what opens the App Store itself.
    if (app === 'iphone') window.location.href = APP_STORE_URL
    else window.open(MS_STORE_URL, '_blank', 'noopener,noreferrer')
  }

  const mainButton = (placement: string, className = '') => {
    const cls = `inline-flex items-center justify-center gap-2.5 px-8 py-4 rounded-2xl bg-brand-600 hover:brightness-[1.1] text-white font-semibold text-[16px] whitespace-nowrap transition-[filter,transform] duration-200 active:scale-[0.97] select-none ${className}`
    return app ? (
      <a
        href={app === 'windows' ? MS_STORE_URL : APP_STORE_URL}
        target={app === 'windows' ? '_blank' : undefined}
        rel="noopener noreferrer"
        onClick={() => capture(app === 'windows' ? 'ms_store_clicked' : 'app_store_clicked', { placement })}
        className={cls}
      >
        {app === 'windows' ? <WindowsIcon /> : <AppleIcon />}{label}
      </a>
    ) : <button onClick={openBrowser} className={cls}>{label}</button>
  }

  const browserInstead = (placement: string) => app && (
    <button
      onClick={() => { capture('browser_instead_clicked', { placement, device }); openBrowser() }}
      className="text-[13px] leading-relaxed py-1 underline underline-offset-4 hover:opacity-70 transition-opacity"
      style={{ color: 'var(--fg-muted)' }}
    >
      {app === 'iphone' ? 'Use it in your browser instead' : 'Can’t install it, or lectures not in English? Use your browser'}
    </button>
  )

  const play = (from: string) => { capture('home_sample_clicked', { from }); setDemo(from) }

  const heading = 'text-[28px] sm:text-[38px] font-bold tracking-tight leading-tight text-balance'
  const card = { background: 'var(--surface)', border: '1px solid var(--border)' }

  return (
    <main className="relative overflow-x-hidden" style={{ background: 'var(--bg)', color: 'var(--fg)' }}>
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div
          className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[900px] h-[900px] rounded-full blur-[150px] animate-float"
          style={{ background: 'radial-gradient(ellipse, var(--accent-glow), transparent)' }}
        />
      </div>

      <header className="relative z-20 flex items-center justify-between gap-2 px-5 sm:px-12 h-16">
        <BrandMark />
        <div className="flex items-center gap-2 sm:gap-5 text-[13px] font-medium" style={{ color: 'var(--fg-muted)' }}>
          <a href="#how" className="hidden sm:block hover:opacity-70 transition-opacity">How it works</a>
          <a href="#pricing" className="hidden sm:block hover:opacity-70 transition-opacity">Pricing</a>
          <LanguageMenu current="en" label="Language" />
          <ThemeToggle />
          <button onClick={() => router.push(authed ? '/dashboard' : '/login')} className="whitespace-nowrap hover:opacity-70 transition-opacity">
            {authed ? 'Open Demist' : 'Sign in'}
          </button>
        </div>
      </header>

      {/* ── Hero ── */}
      <section className="relative z-10 max-w-6xl mx-auto px-6 sm:px-12 pt-8 sm:pt-14 pb-14 lg:min-h-[calc(100dvh-9rem)] grid lg:grid-cols-[1.15fr_1fr] gap-10 lg:gap-14 items-center">
        <div className="text-center lg:text-left">
          <h1 className="text-[42px] sm:text-[60px] lg:text-[66px] font-bold tracking-tight leading-[1.04] mb-5">
            <span style={{ color: 'var(--accent)' }}>Never</span> feel lost in a lecture again.
          </h1>
          <p className="text-[17px] sm:text-[19px] leading-relaxed mb-7 max-w-[480px] mx-auto lg:mx-0" style={{ color: 'var(--fg-muted)' }}>
            Demist explains the hard words as your lecturer says them, then writes your notes and flashcards.
          </p>
          <div ref={heroButtons} className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center lg:justify-start gap-3 mb-3" style={rise(120)}>
            {mainButton('hero_main')}
            <button
              onClick={() => play('hero')}
              className="px-6 py-4 rounded-2xl font-semibold text-[15px] whitespace-nowrap transition-transform duration-200 active:scale-[0.97] select-none"
              style={{ background: 'var(--surface)', border: '1px solid var(--border-strong)', color: 'var(--fg)' }}
            >
              See a 30-second sample
            </button>
          </div>
          <p className="text-[13px] mb-1" style={{ color: 'var(--fg-muted)' }}>Free plan. No card needed.</p>
          {browserInstead('hero')}
        </div>
        <HeroPreview onPlay={() => play('preview')} />
      </section>

      {/* ── Trust ──
          Narrow on purpose: "audio stays on your device" is true of live
          recording in the apps only, and it is not "works offline" (a Store
          submission was once rejected over that difference). */}
      <section aria-label="About Demist" className="relative z-10 px-6 sm:px-12 py-7" style={{ borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)' }}>
        <ul className="max-w-5xl mx-auto grid sm:grid-cols-3 gap-4 sm:gap-8 text-center text-[13px] leading-relaxed" style={{ color: 'var(--fg-muted)' }}>
          <li><strong className="block text-[14px]" style={{ color: 'var(--fg)' }}>Made by a charity</strong>Demist is built by Graceful Minds.</li>
          <li><strong className="block text-[14px]" style={{ color: 'var(--fg)' }}>Your lecture audio stays with you</strong>The apps turn live speech into text on your own device.</li>
          <li><strong className="block text-[14px]" style={{ color: 'var(--fg)' }}>On what you already have</strong>Windows, iPhone, or any modern browser.</li>
        </ul>
      </section>

      {/* ── How it works ── */}
      <section id="how" className="relative z-10 px-5 sm:px-12 py-16 sm:py-24 max-w-6xl mx-auto scroll-mt-6">
        <span id="features" aria-hidden />
        <h2 className={`${heading} text-center mb-10 sm:mb-12`}>One lecture, start to finish.</h2>
        <ol className="grid md:grid-cols-3 gap-4">
          {STAGES.map(({ when, title, body, Icon }, i) => (
            <li key={when} className="rounded-3xl p-6 flex flex-col" style={card}>
              <p className="flex items-center gap-2 text-[13px] font-semibold mb-3" style={{ color: 'var(--accent)' }}><Icon />{when}</p>
              <p className="text-[18px] font-bold leading-snug mb-2">{title}</p>
              <p className="text-[14px] leading-relaxed mb-5" style={{ color: 'var(--fg-muted)' }}>{body}</p>
              <div className="mt-auto rounded-2xl p-4 text-[13px] leading-relaxed" style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent-border)' }}>
                {i === 0 && <><p className="font-semibold mb-0.5">Phonological loop</p><p style={{ color: 'var(--fg-muted)' }}>The part of working memory that briefly holds sounds and words, like an inner voice.</p></>}
                {i === 1 && (
                  <>
                    <p className="font-semibold mb-1">Working memory</p>
                    <ul className="list-disc pl-4 space-y-0.5" style={{ color: 'var(--fg-muted)' }}>
                      <li>Proposed by Baddeley and Hitch in 1974.</li>
                      <li>&ldquo;The essay is due on the 12th of December.&rdquo;</li>
                    </ul>
                  </>
                )}
                {i === 2 && <><p className="font-semibold mb-0.5">What does the phonological loop do?</p><p style={{ color: 'var(--fg-muted)' }}>Again · Hard · Good · Easy</p></>}
              </div>
            </li>
          ))}
        </ol>
        <div className="text-center mt-8">
          <button onClick={() => play('how')} className="px-6 py-3.5 rounded-2xl font-semibold text-[15px] transition-transform active:scale-[0.97]" style={{ background: 'var(--surface)', border: '1px solid var(--border-strong)' }}>
            Watch it happen in 30 seconds
          </button>
        </div>

        <ul className="grid sm:grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-6 mt-14">
          {ALSO.map(({ title, body, Icon }) => (
            <li key={title} className="flex gap-3">
              <span className="mt-0.5 shrink-0" style={{ color: 'var(--accent)' }}><Icon /></span>
              <span>
                <span className="block text-[14px] font-semibold mb-0.5">{title}</span>
                <span className="block text-[13px] leading-relaxed" style={{ color: 'var(--fg-muted)' }}>{body}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      {TESTIMONIALS.length > 0 && (
        <section id="students" className="relative z-10 px-5 sm:px-12 py-16 sm:py-20 max-w-6xl mx-auto">
          <h2 className={`${heading} text-center mb-10`}>What students say.</h2>
          <div className="flex flex-wrap justify-center gap-4">
            {TESTIMONIALS.map(t => (
              <figure key={t.quote} className="rounded-3xl p-6 w-full sm:max-w-[340px] flex flex-col" style={card}>
                <blockquote className="text-[15px] leading-relaxed mb-4">&ldquo;{t.quote}&rdquo;</blockquote>
                <figcaption className="mt-auto text-[13px]" style={{ color: 'var(--fg-muted)' }}>
                  <span className="font-semibold" style={{ color: 'var(--fg)' }}>{t.name}</span>{t.detail ? `, ${t.detail}` : ''}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      {/* ── Who it is for ── */}
      <section id="who" className="relative z-10 px-5 sm:px-12 py-16 sm:py-20 max-w-6xl mx-auto">
        <h2 className={`${heading} text-center mb-10`}>Made for students who find lectures hard to follow.</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {NEED_PAGES.map(p => (
            <a key={p.slug} href={`/for/${p.slug}`} className="rounded-2xl p-5 block hover:brightness-[0.98] transition-[filter]" style={card}>
              <span className="block text-[15px] font-semibold leading-snug mb-1.5">{WHO[p.slug]?.title ?? p.title}</span>
              <span className="block text-[13px] leading-relaxed" style={{ color: 'var(--fg-muted)' }}>{WHO[p.slug]?.body}</span>
            </a>
          ))}
        </div>
      </section>

      <Pricing authed={authed} onStart={() => start('pricing')} />

      {/* ── Where to get it ──
          The Mac line says beta and points at the install guide, because the
          build is unsigned and macOS warns the first time it is opened. */}
      <section id="download" className="relative z-10 px-5 sm:px-12 py-16 sm:py-20 max-w-6xl mx-auto">
        <h2 className={`${heading} text-center mb-10`}>Get Demist.</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <a id="windows" href={MS_STORE_URL} target="_blank" rel="noopener noreferrer" onClick={() => capture('ms_store_clicked', { placement: 'section' })} className="rounded-2xl p-5 block hover:brightness-[0.98] transition-[filter]" style={card}>
            <span className="flex items-center gap-2 text-[15px] font-semibold mb-1.5"><WindowsIcon />Windows</span>
            <span className="block text-[13px] leading-relaxed mb-3" style={{ color: 'var(--fg-muted)' }}>Free, no limit on recording. For lectures in English. Windows 10 and 11.</span>
            <span className="text-[13px] font-semibold" style={{ color: 'var(--accent)' }}>Microsoft Store →</span>
          </a>
          <a id="iphone" href={APP_STORE_URL} target="_blank" rel="noopener noreferrer" onClick={() => capture('app_store_clicked', { placement: 'section' })} className="rounded-2xl p-5 block hover:brightness-[0.98] transition-[filter]" style={card}>
            <span className="flex items-center gap-2 text-[15px] font-semibold mb-1.5"><AppleIcon />iPhone</span>
            <span className="block text-[13px] leading-relaxed mb-3" style={{ color: 'var(--fg-muted)' }}>Free, no limit on recording, and it keeps listening with the screen locked. iOS 16.4 or later.</span>
            <span className="text-[13px] font-semibold" style={{ color: 'var(--accent)' }}>App Store →</span>
          </a>
          <button id="browser" onClick={openBrowser} className="rounded-2xl p-5 text-left flex flex-col items-start hover:brightness-[0.98] transition-[filter]" style={card}>
            <span className="text-[15px] font-semibold mb-1.5">Any browser</span>
            <span className="block text-[13px] leading-relaxed mb-3" style={{ color: 'var(--fg-muted)' }}>Nothing to install, and it follows lectures in other languages. Works on Android, Mac and Chromebook.</span>
            <span className="text-[13px] font-semibold" style={{ color: 'var(--accent)' }}>{authed ? 'Open Demist →' : 'Start free →'}</span>
          </button>
          <a id="mac" href={MAC_SUPPORT_URL} onClick={() => capture('mac_install_guide_clicked', { placement: 'section' })} className="rounded-2xl p-5 block hover:brightness-[0.98] transition-[filter]" style={card}>
            <span className="flex items-center gap-2 text-[15px] font-semibold mb-1.5"><AppleIcon />Mac, beta</span>
            <span className="block text-[13px] leading-relaxed mb-3" style={{ color: 'var(--fg-muted)' }}>For M1 and newer. macOS shows a warning the first time you open it, and the guide explains what to do.</span>
            <span className="text-[13px] font-semibold" style={{ color: 'var(--accent)' }}>Install guide →</span>
          </a>
        </div>
      </section>

      {/* ── FAQ ── every answer stays in the page for search, folded away. */}
      <section id="faq" className="relative z-10 px-5 sm:px-12 py-16 sm:py-20 max-w-3xl mx-auto">
        <h2 className={`${heading} text-center mb-8`}>Common questions.</h2>
        {FAQS.map((f, i) => (
          <div key={f.q} hidden={i >= FIRST_FAQS && !allFaqs}><FaqItem q={f.q} a={f.a} /></div>
        ))}
        {!allFaqs && (
          <button onClick={() => setAllFaqs(true)} className="block mx-auto mt-6 text-[14px] font-medium underline underline-offset-4 hover:opacity-70 transition-opacity" style={{ color: 'var(--fg-muted)' }}>
            Show all {FAQS.length} questions
          </button>
        )}
      </section>

      {/* ── Final CTA ── */}
      <section className="relative z-10 px-6 py-20 sm:py-28 text-center">
        <h2 className="text-balance text-[32px] sm:text-[48px] font-bold tracking-tight mb-4 leading-[1.08] max-w-lg mx-auto">Take it to your next lecture.</h2>
        <p className="text-[16px] mb-8" style={{ color: 'var(--fg-muted)' }}>Free plan. No card needed.</p>
        {mainButton('final_main')}
        <div className="mt-3">{browserInstead('final')}</div>
      </section>

      {/* Demist is Graceful Minds, so this is the logo on its own, not a block
          explaining a relationship. 300px keeps the slogan readable. */}
      <section id="graceful-minds" className="relative z-10 px-6 pb-16 flex justify-center">
        <GracefulMindsLogo width={300} />
      </section>

      {/* ── Guides ── plain links, so these pages are reachable by more than
          the sitemap, for people and for search engines. */}
      <nav aria-label="Guides" className="relative z-10 px-6 sm:px-12 pt-10 pb-2 text-[12px] leading-relaxed" style={{ borderTop: '1px solid var(--border)', color: 'var(--fg-faint)' }}>
        <p className="mb-2">
          <span className="font-semibold">Demist for </span>
          {[...NEED_PAGES, ...SUBJECT_PAGES].map((p, i) => (
            <span key={p.slug}>{i > 0 && ' · '}<a href={`/for/${p.slug}`} className="underline-offset-2 hover:underline">{p.audience}</a></span>
          ))}
        </p>
        <p className="mb-2">
          <span className="font-semibold">Compare </span>
          {COMPARE_PAGES.map(p => (
            <span key={p.slug}><a href={`/compare/${p.slug}`} className="underline-offset-2 hover:underline">Demist vs {p.name}</a>{' · '}</span>
          ))}
          <a href="/lecture-notes" className="underline-offset-2 hover:underline">Lecture notes</a>
          {' · '}
          <a href="/lecture-recordings" className="underline-offset-2 hover:underline">Using lecture recordings</a>
          {' · '}
          <a href="/for-lecturers" className="underline-offset-2 hover:underline">For lecturers</a>
        </p>
        <p>
          <span className="font-semibold">Best lecture apps </span>
          {BEST_PAGES.map((p, i) => (
            <span key={p.slug}>{i > 0 && ' · '}<a href={`/best/${p.slug}`} className="underline-offset-2 hover:underline">{p.linkText ?? `for ${p.audience}`}</a></span>
          ))}
        </p>
        <div className="mt-2"><LanguageLinks current="en" /></div>
      </nav>

      {/* Bottom padding on phones clears the fixed button. */}
      <footer className="relative z-10 px-6 sm:px-12 pt-8 pb-28 sm:pb-8 flex flex-wrap items-center justify-between gap-4" style={{ borderTop: '1px solid var(--border)' }}>
        <BrandMark />
        <div className="flex flex-wrap items-center gap-5 text-[12px]" style={{ color: 'var(--fg-faint)' }}>
          <a href="/about">About us</a>
          <a href="/support">Support</a>
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
          <p>© {new Date().getFullYear()} Graceful Minds</p>
        </div>
      </footer>

      {/* ── Phone button ── only once the main one has scrolled away. */}
      {pastHero && !demo && (
        <div className="sm:hidden fixed inset-x-0 bottom-0 z-40 px-4 pt-3" style={{ background: 'var(--mobile-nav-bg)', borderTop: '1px solid var(--border)', paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
          {mainButton('sticky', 'w-full')}
        </div>
      )}

      {demo && (
        <SampleLecture
          source={`home_${demo}`}
          recordLabel={label}
          onClose={() => setDemo(null)}
          onRecord={() => { setDemo(null); start('sample') }}
        />
      )}
    </main>
  )
}

function FaqItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="py-5" style={{ borderBottom: '1px solid var(--border)' }}>
      <button onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full flex items-start justify-between gap-4 text-left">
        <span className="text-[16px] font-semibold leading-snug">{q}</span>
        <span className="shrink-0 mt-0.5" style={{ color: 'var(--fg-faint)', transform: open ? 'rotate(180deg)' : 'none', transition: `transform 320ms ${SPRING}` }}><ChevronIcon /></span>
      </button>
      {/* 0fr to 1fr animates to a height nobody has to measure. */}
      <div style={{ display: 'grid', gridTemplateRows: open ? '1fr' : '0fr', transition: `grid-template-rows 340ms ${SPRING}` }}>
        <div style={{ overflow: 'hidden', minHeight: 0 }}>
          <p className="mt-3 pb-1 text-[14px] leading-relaxed" style={{ color: 'var(--fg-muted)' }}>{a}</p>
        </div>
      </div>
    </div>
  )
}
