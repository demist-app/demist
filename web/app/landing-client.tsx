'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTheme } from 'next-themes'
import { createClient } from '@/lib/supabase'
import { localPrice } from '@/lib/localPrice'
import { capture } from '@/lib/analytics'
import { FAQ as FAQS } from '@/lib/faq'
import { APP_STORE_URL, MAC_SUPPORT_URL, MS_STORE_URL } from '@/lib/links'
import { detectDesktopPlatform, isMobileUA } from '@/lib/platform'
import { isElectronNative } from '@/lib/electronNative'
import { PRO_LIVE } from '@/lib/subscription'
import { SUBJECT_PAGES } from '@/lib/subjectPages'
import { NEED_PAGES } from '@/lib/needPages'
import { COMPARE_PAGES } from '@/lib/comparePages'
import { BEST_PAGES } from '@/lib/bestPages'
import { BrandMark, GracefulMindsLogo } from '@/components/BrandMark'
import { LanguageLinks, LanguageMenu } from '@/components/LanguageMenu'

const SPRING = 'cubic-bezier(0.16, 1, 0.3, 1)'

function anim(delay: number, duration = 580) {
  return { style: { animation: `step-fade-up ${duration}ms ${SPRING} ${delay}ms both` } }
}

function useInView(threshold = 0.08) {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const obs = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { setVisible(true); obs.disconnect() }
    }, { threshold })
    obs.observe(el)
    return () => obs.disconnect()
  }, [threshold])
  return { ref, visible }
}

function scrollAnim(visible: boolean, delay: number, duration = 560) {
  return visible
    ? { style: { animation: `step-fade-up ${duration}ms ${SPRING} ${delay}ms both` } }
    : { style: { opacity: 0, transform: 'translateY(18px)' } }
}

// Deterministic waveform bar heights
const BARS = [10, 22, 34, 26, 14, 38, 28, 18, 32, 42, 30, 16, 36, 26, 18, 12, 30, 22, 14, 20]

const FEATURES = [
  {
    title: 'Live concept detection',
    body: 'Demist listens to your microphone and flags unfamiliar concepts as your lecturer speaks. Each definition shows on screen, matched to your subject and year.',
    Icon: MicIcon,
    tag: null as string | null,
  },
  {
    title: 'Automatic glossary',
    body: 'Demist saves every concept with its definition. Your glossary fills itself while you focus on the lecture.',
    Icon: BookIcon,
    tag: null as string | null,
  },
  {
    title: 'Spaced repetition flashcards',
    body: <>Demist queues each concept as a flashcard and uses <span style={{ color: "var(--accent)", fontWeight: 500 }}>SM-2 spaced repetition</span> to schedule reviews at the right time.</>,
    Icon: CardIcon,
    tag: null as string | null,
  },
  {
    title: 'Full lecture notes',
    body: 'When the lecture ends, Demist writes notes from the transcript: headings and points you can revise from, with deadlines and exam hints in your lecturer\'s own words. 3 a month free, every lecture with Pro.',
    Icon: SummaryIcon,
    tag: null as string | null,
  },
  {
    title: 'File import',
    body: 'Upload a recording, slide deck, or transcript. Demist pulls every unfamiliar concept and builds your glossary in seconds.',
    Icon: ImportIcon,
    tag: 'New' as string | null,
  },
  {
    title: 'Full session history',
    body: 'Every lecture you record or import is stored with its terms, transcript and notes. In the Windows app with Pro you can listen back to the lecture too. Rename sessions and come back to anything.',
    Icon: HistoryIconFeat,
    tag: null as string | null,
  },
  {
    title: 'Notion sync',
    body: 'Export your glossary or summaries to Notion in one tap, or import your own lecture notes to extract terms automatically.',
    Icon: NotionIconFeat,
    tag: 'New' as string | null,
  },
  {
    title: 'Quiz mode',
    body: 'Test yourself on your glossary with multiple-choice or recall questions. A results screen shows what you got wrong so you can retry just those terms.',
    Icon: QuizIconFeat,
    tag: 'New' as string | null,
  },
]

const STEPS = [
  {
    n: '01',
    title: 'Record live or import from anywhere',
    body: 'Tap record before a lecture, or upload a recording or slide deck. In the browser there is nothing to set up or install, and the Windows app is a single install from the Microsoft Store.',
  },
  {
    n: '02',
    title: 'Unfamiliar terms are explained as they appear',
    body: 'During live recording, definitions pop up on screen the moment your lecturer says something you might not know. For imports, Demist scans the full content.',
  },
  {
    n: '03',
    title: 'Your glossary and flashcards build themselves',
    body: <>Every concept is saved with its definition, and your lecture notes are written for you. Flashcards queue with <span style={{ color: "var(--accent)", fontWeight: 500 }}>spaced repetition</span> on a schedule built around when you&apos;ll forget.</>,
  },
]

function BrowserInstead({ onClick, className }: { onClick: () => void; className: string }) {
  return (
    <button
      onClick={onClick}
      className={`block mx-auto text-[13px] leading-relaxed py-1 underline underline-offset-4 hover:opacity-70 transition-opacity ${className}`}
      style={{ color: 'var(--fg-muted)' }}
    >
      Can&apos;t install it, or lectures not in English? Use your browser
    </button>
  )
}

export default function LandingClient() {
  const router = useRouter()
  const [authed, setAuthed] = useState(false)
  const [elapsed, setElapsed] = useState(154)
  const [cardVisible, setCardVisible] = useState(false)
  const [termHighlighted, setTermHighlighted] = useState(false)
  // Defaults to Windows on the server and on first paint (most visitors, and
  // it avoids a layout shift for the majority), then swaps to Mac after
  // mount if the UA says so. A single platform-matched secondary button reads
  // as one deliberate choice; two stacked buttons of unequal visual weight
  // next to the primary CTA read as clutter, which is exactly what this
  // replaced. The other platform is never hidden, just demoted to the small
  // link underneath - both Windows and Mac sections further down the page
  // still get equal, full-width treatment.
  const [heroPlatform, setHeroPlatform] = useState<'windows' | 'mac' | 'iphone'>('windows')
  // New visitors on Windows are sent to the app first (owner decision
  // 2026-12-24): recording there costs us nothing per hour and has no limit.
  // The browser stays one small link away for a school or work laptop. Not for
  // anyone whose browser is in another language, because the Windows app
  // understands English only, and not for someone already signed in.
  const [appFirstHere, setAppFirstHere] = useState(true)
  useEffect(() => {
    setAppFirstHere(detectDesktopPlatform() === 'windows' && !isMobileUA() && !isElectronNative() && /^en\b/i.test(navigator.language || 'en'))
  }, [])
  useEffect(() => {
    if (/iPhone|iPod/.test(navigator.userAgent)) {
      setHeroPlatform('iphone')
    } else if (/Macintosh|Mac OS X/.test(navigator.userAgent) && !/iPad/.test(navigator.userAgent)) {
      setHeroPlatform('mac')
    }
  }, [])
  const iphoneRef = useInView()

  const featuresRef = useInView()
  const stepsRef = useInView()
  const winRef = useInView()
  const macRef = useInView()
  const faqRef = useInView()
  const ctaRef = useInView()

  useEffect(() => {
    // getSession() reads from cookie, no network round-trip. getUser() requires a
    // server validation call that can take 5-30s on a cold Supabase instance.
    createClient().auth.getSession().then(({ data }) => {
      if (data.session) setAuthed(true)
    })
  }, [])

  useEffect(() => {
    const t = setInterval(() => setElapsed(e => e + 1), 1000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = []
    let cancelled = false
    const t = (fn: () => void, ms: number) => { const id = setTimeout(fn, ms); timers.push(id) }

    const cycle = (initialDelay: number) => {
      t(() => {
        if (cancelled) return
        setTermHighlighted(true)
        t(() => {
          if (cancelled) return
          setCardVisible(true)
          t(() => {
            if (cancelled) return
            setCardVisible(false)
            setTermHighlighted(false)
            cycle(1800)
          }, 3400)
        }, 400)
      }, initialDelay)
    }

    cycle(1600)
    return () => { cancelled = true; timers.forEach(clearTimeout) }
  }, [])

  const fmt = (s: number) =>
    `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

  const appFirst = appFirstHere && !authed

  const cta = () => {
    capture('get_started_clicked')
    router.push(authed ? '/dashboard' : '/login')
  }

  const browserInstead = (placement: string) => {
    capture('browser_instead_clicked', { placement })
    cta()
  }

  // Pro waitlist. Deliberately does NOT require an account: the whole point is
  // to measure interest from people who have not signed up, and asking them to
  // make an account first would only count the ones who already did.
  //
  // This used to INSERT straight into pro_waitlist with the public anon key.
  // It now posts to /api/waitlist/join, because confirming an address needs a
  // token the visitor must not be able to see and a mail API key that must not
  // ship to a browser - neither of which a client-side insert can have. See
  // migration 026; anon's INSERT grant is revoked, so this is the only route in.
  const [waitEmail, setWaitEmail] = useState('')
  const [waitState, setWaitState] =
    useState<'idle' | 'saving' | 'sent' | 'already' | 'error'>('idle')
  // The banner is dismissible and stays dismissed. A bar pinned over every
  // scroll position is only acceptable if it can be got rid of once.
  const [bannerOpen, setBannerOpen] = useState(false)
  const bannerInputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    try { setBannerOpen(localStorage.getItem('demist_pro_banner_dismissed') !== '1') }
    catch { setBannerOpen(true) }
  }, [])
  const dismissBanner = () => {
    setBannerOpen(false)
    try { localStorage.setItem('demist_pro_banner_dismissed', '1') } catch { /* private mode */ }
  }

  // Real price for the PRO_LIVE pitch below, not a hardcoded figure that can
  // drift from what Stripe actually charges - same reasoning as
  // PaywallModal's own fetch. No auth needed (stripe-prices is public); a
  // logged-out landing page visitor is exactly who this display is for.
  const [proPriceText, setProPriceText] = useState<string | null>(null)
  useEffect(() => {
    if (!PRO_LIVE) return
    createClient().functions.invoke('stripe-prices').then(({ data }) => {
      // In the visitor's own currency, as Checkout will charge it.
      const month = localPrice(data?.month ?? null)
      if (!month) return
      try {
        setProPriceText(
          new Intl.NumberFormat(undefined, { style: 'currency', currency: month.currency, minimumFractionDigits: 2 })
            .format(month.unitAmount / 100),
        )
      } catch { /* Intl threw on an unexpected currency code - just skip the price */ }
    }).catch(() => {})
  }, [])

  const joinWaitlist = async () => {
    const email = waitEmail.trim()
    if (!email || waitState === 'saving') return
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { setWaitState('error'); return }
    setWaitState('saving')
    try {
      const res = await fetch('/api/waitlist/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, source: 'landing' }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        console.error('waitlist join failed:', data?.error ?? res.status)
        setWaitState('error')
        return
      }
      // Note what is being counted: a confirmation has been REQUESTED, not
      // granted. The join is only real once they click the link, and mixing
      // the two would make the funnel read as healthier than it is.
      capture('pro_waitlist_requested', { source: 'landing', outcome: data?.status ?? 'sent' })
      setWaitState(data?.status === 'already_verified' ? 'already' : 'sent')
    } catch (e) {
      console.error('waitlist join failed:', e)
      setWaitState('error')
    }
  }

  return (
    <main className="relative overflow-x-hidden" style={{ background: 'var(--bg)', color: 'var(--fg)' }}>

      {/* ── Pro waitlist banner ──
          FIXED rather than sticky, deliberately: <main> above carries
          overflow-x-hidden, which makes it the nearest scrolling ancestor and
          silently breaks position:sticky for anything inside it. Fixed always
          works, at the cost of needing the spacer below to keep the nav clear.
          Dismissible, and dismissal persists - a bar pinned over every scroll
          position has to be losable. */}
      {bannerOpen && (
        <div
          className="fixed top-0 left-0 right-0 z-50"
          style={{
            background: 'var(--surface-2)',
            borderBottom: '1px solid var(--border)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
          }}
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-8 h-[52px] flex items-center gap-3">
            <span
              aria-hidden
              className="hidden sm:inline-block w-1.5 h-1.5 rounded-full shrink-0"
              style={{ background: 'var(--accent-solid)' }}
            />
            {!PRO_LIVE && (waitState === 'sent' || waitState === 'already') ? (
              <p className="flex-1 text-[13px] font-medium truncate" style={{ color: 'var(--accent)' }}>
                {waitState === 'already'
                  ? 'You’re already on the Pro waitlist. We’ll email you once, when it’s ready.'
                  : 'Check your inbox and confirm your email to save your place.'}
              </p>
            ) : PRO_LIVE ? (
              <>
                <p className="flex-1 min-w-0 text-[13px] truncate">
                  <span className="font-semibold">Demist Pro is here.</span>
                  <span className="hidden sm:inline" style={{ color: 'var(--fg-muted)' }}>
                    {' '}Your whole term, not just the last few days{proPriceText ? ` · ${proPriceText}/mo` : ''}. New accounts get their first 7 days free.
                  </span>
                </p>
                <button
                  onClick={() => {
                    if (!appFirst) return cta()
                    capture('ms_store_clicked', { placement: 'banner' })
                    window.open(MS_STORE_URL, '_blank', 'noopener,noreferrer')
                  }}
                  className="px-4 py-1.5 rounded-xl text-[13px] font-semibold text-white whitespace-nowrap transition-all active:scale-[0.97]"
                  style={{ background: 'var(--accent-solid)' }}
                >
                  {authed ? 'Upgrade →' : appFirst ? 'Get the app →' : 'Get started →'}
                </button>
              </>
            ) : (
              <>
                <p className="flex-1 min-w-0 text-[13px] truncate">
                  <span className="font-semibold">Demist Pro is coming.</span>
                  <span className="hidden sm:inline" style={{ color: 'var(--fg-muted)' }}>
                    {' '}Longer lectures, unlimited exports, priority on new features.
                  </span>
                </p>

                {/* Inline form from sm up, where there is room for it. */}
                <input
                  ref={bannerInputRef}
                  type="email"
                  value={waitEmail}
                  onChange={e => { setWaitEmail(e.target.value); if (waitState === 'error') setWaitState('idle') }}
                  onKeyDown={e => { if (e.key === 'Enter') joinWaitlist() }}
                  placeholder="your@email.com"
                  aria-label="Email address for the Pro waitlist"
                  className="hidden sm:block w-[190px] rounded-xl px-3 py-1.5 text-[13px] focus:outline-none"
                  style={{ background: 'var(--bg)', border: `1px solid ${waitState === 'error' ? '#ef4444' : 'var(--border)'}`, color: 'var(--fg)' }}
                />
                {/* Deliberately NOT disabled on an empty field. This bar exists
                    to be noticed, and a permanently greyed-out button is the
                    opposite of that - it read as broken in a screenshot before
                    anything had been typed. With nothing entered it puts the
                    cursor in the field instead, which is what the click meant. */}
                <button
                  onClick={() => { if (waitEmail.trim()) joinWaitlist(); else bannerInputRef.current?.focus() }}
                  disabled={waitState === 'saving'}
                  className="hidden sm:block px-4 py-1.5 rounded-xl text-[13px] font-semibold text-white whitespace-nowrap transition-all active:scale-[0.97] disabled:opacity-40"
                  style={{ background: 'var(--accent-solid)' }}
                >
                  {waitState === 'saving' ? 'Joining…' : 'Join'}
                </button>

                {/* Below sm there is no room for a field, so send them to the
                    full section rather than cramming one in. */}
                <a
                  href="#pro-waitlist"
                  className="sm:hidden px-3.5 py-1.5 rounded-xl text-[12px] font-semibold text-white whitespace-nowrap"
                  style={{ background: 'var(--accent-solid)' }}
                >
                  Join
                </a>
              </>
            )}
            <button
              onClick={dismissBanner}
              aria-label="Dismiss the Pro waitlist banner"
              className="shrink-0 w-7 h-7 -mr-1 rounded-lg flex items-center justify-center text-[16px] leading-none transition-opacity hover:opacity-100 opacity-50"
              style={{ color: 'var(--fg)' }}
            >
              ×
            </button>
          </div>
        </div>
      )}
      {/* Keeps the nav clear of the fixed bar above. 53, not 52: the bar is a
          52px row PLUS its 1px bottom border, and at 52 the border sat over
          the top pixel of the nav. */}
      {bannerOpen && <div aria-hidden className="h-[53px]" />}

      {/* Fixed ambient glows */}
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div
          className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[900px] h-[900px] rounded-full blur-[150px] animate-float"
          style={{ background: 'radial-gradient(ellipse, var(--accent-glow), transparent)' }}
        />
        <div
          className="absolute bottom-0 right-0 w-[500px] h-[500px] rounded-full blur-[110px] animate-float"
          style={{ background: 'radial-gradient(ellipse, var(--accent-soft), transparent)', animationDelay: '-4s' }}
        />
      </div>

      {/* ── Nav ── */}
      <header
        className="relative z-20 flex items-center justify-between gap-2 px-5 sm:px-12 h-16"
        {...anim(0)}
      >
        <BrandMark />
        <div className="flex items-center gap-2 sm:gap-4">
          <LanguageMenu current="en" label="Language" />
          <ThemeToggle />
          <button
            onClick={cta}
            className="text-[13px] font-medium whitespace-nowrap transition-colors duration-200"
            style={{ color: 'var(--fg-muted)' }}
            onMouseEnter={e => (e.currentTarget.style.color = 'var(--fg)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'var(--fg-muted)')}
          >
            {authed ? 'Open app →' : 'Sign in'}
          </button>
        </div>
      </header>

      {/* ── Hero ── */}
      <section className="relative z-10 min-h-[calc(100dvh-4rem)] flex flex-col items-center justify-center text-center px-6 pb-12">

        <h1 className="text-[44px] sm:text-[66px] lg:text-[76px] font-bold tracking-tight leading-[1.04] mb-6 max-w-3xl" style={{ color: 'var(--fg)' }}>
          {[
            { word: 'Never', accent: true, delay: 140 },
            { word: 'feel', accent: false, delay: 195 },
            { word: 'lost', accent: false, delay: 250 },
          ].map(({ word, accent, delay }) => (
            <span
              key={word}
              className="inline-block mr-[0.22em]"
              style={{ animation: `step-fade-up 560ms ${SPRING} ${delay}ms both`, color: accent ? 'var(--accent)' : undefined }}
            >
              {word}
            </span>
          ))}
          <br />
          {[
            { word: 'in', delay: 310 },
            { word: 'a', delay: 355 },
            { word: 'lecture', delay: 400 },
            { word: 'again.', delay: 445 },
          ].map(({ word, delay }) => (
            <span
              key={word}
              className="inline-block mr-[0.22em]"
              style={{ animation: `step-fade-up 560ms ${SPRING} ${delay}ms both` }}
            >
              {word}
            </span>
          ))}
        </h1>

        <p
          className="text-[16px] sm:text-[18px] leading-relaxed mb-10 max-w-[480px]"
          style={{ color: 'var(--fg-muted)', ...anim(240).style }}
        >
          Record a live lecture and Demist explains the jargon on screen as your lecturer says it, translates it if English isn't your first language, and writes your lecture notes, glossary and flashcards for you. The Windows and Mac apps turn the lecture into text on your own device, so the audio never leaves it, and your transcript and notes are always yours to copy or export.
        </p>

        <div className="flex flex-col sm:flex-row items-center gap-3 mb-4" {...anim(320)}>
          {appFirst ? (
            <a
              href={MS_STORE_URL}
              target="_blank" rel="noopener noreferrer"
              onClick={() => capture('ms_store_clicked', { placement: 'hero_main' })}
              className="flex items-center gap-2.5 px-8 py-4 rounded-2xl bg-brand-600 hover:brightness-[1.1] text-white font-semibold text-[15px] transition-all duration-200 hover:shadow-[0_0_24px_rgba(91,63,143,0.25)] active:scale-[0.97] select-none"
            >
              <WindowsIcon />
              Get the free Windows app
            </a>
          ) : (
          <button
            onClick={cta}
            className="px-8 py-4 rounded-2xl bg-brand-600 hover:brightness-[1.1] text-white font-semibold text-[15px] transition-all duration-200 hover:shadow-[0_0_24px_rgba(91,63,143,0.25)] active:scale-[0.97] select-none"
          >
            {authed ? 'Open app →' : 'Get started free →'}
          </button>
          )}
          {/* Secondary for everyone but new Windows visitors (appFirst above).
              The browser app is the shortest path for the rest and the one that works on every device they
              might be reading this on; this is for the ones who already know
              they want it installed. One button, matched to the visitor's
              own platform (see heroPlatform above) - showing Windows AND Mac
              side by side or stacked here forced two visually unequal
              buttons (Mac's beta pill, different link target) into the same
              row as the primary CTA, reading as clutter rather than a clean
              choice. Nothing is hidden: the other platform is one line below. */}
          {heroPlatform === 'iphone' ? (
            <a
              href={APP_STORE_URL}
              target="_blank" rel="noopener noreferrer"
              onClick={() => capture('app_store_clicked', { placement: 'hero' })}
              className="flex items-center gap-2.5 px-6 py-4 rounded-2xl font-semibold text-[15px] transition-all duration-200 active:scale-[0.97] select-none hover:brightness-[0.98]"
              style={{ background: 'var(--surface)', border: '1px solid var(--border-strong)', color: 'var(--fg)' }}
            >
              <AppleIcon />
              Get it on iPhone
            </a>
          ) : heroPlatform === 'mac' ? (
            <a
              href={MAC_SUPPORT_URL}
              onClick={() => capture('mac_install_guide_clicked', { placement: 'hero' })}
              className="flex items-center gap-2.5 px-6 py-4 rounded-2xl font-semibold text-[15px] transition-all duration-200 active:scale-[0.97] select-none hover:brightness-[0.98]"
              style={{ background: 'var(--surface)', border: '1px solid var(--border-strong)', color: 'var(--fg)' }}
            >
              <AppleIcon />
              Get it on Mac
              <span className="text-[10px] font-bold tracking-[0.1em] uppercase px-1.5 py-0.5 rounded-md" style={{ background: 'var(--accent-solid)', color: 'white', opacity: 0.85 }}>Beta</span>
            </a>
          ) : !appFirst && (
            <a
              href={MS_STORE_URL}
              target="_blank" rel="noopener noreferrer"
              onClick={() => capture('ms_store_clicked', { placement: 'hero' })}
              className="flex items-center gap-2.5 px-6 py-4 rounded-2xl font-semibold text-[15px] transition-all duration-200 active:scale-[0.97] select-none hover:brightness-[0.98]"
              style={{ background: 'var(--surface)', border: '1px solid var(--border-strong)', color: 'var(--fg)' }}
            >
              <WindowsIcon />
              Get it on Windows
            </a>
          )}
        </div>

        {appFirst ? <BrowserInstead onClick={() => browserInstead('hero')} className="mb-8" /> : (
        <a
          href={heroPlatform === 'windows' ? APP_STORE_URL : MS_STORE_URL}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => capture(heroPlatform === 'windows' ? 'app_store_clicked' : 'ms_store_clicked', { placement: 'hero_secondary' })}
          className="text-[13px] mb-8 -mt-1 hover:opacity-70 transition-opacity select-none"
          style={{ color: 'var(--fg-faint)' }}
        >
          {heroPlatform === 'windows' ? 'Also on iPhone' : 'Also on Windows'} →
        </a>
        )}

        <button
          onClick={() => document.getElementById('features')?.scrollIntoView({ behavior: 'smooth' })}
          className="text-[14px] text-gray-600 hover:text-gray-400 transition-colors px-3 py-2 mb-12 select-none"
          {...anim(350)}
        >
          See how it works ↓
        </button>

        <p className="text-[13px] mb-12 -mt-8" style={{ color: 'var(--fg-faint)', ...anim(380).style }}>
          <span className="sm:hidden">Works instantly in your phone&apos;s browser, no install needed.</span>
          <span className="hidden sm:inline">Free either way. The Windows and Mac apps transcribe on your own machine, so your lecture audio never leaves it.</span>
        </p>

        {/* Product mockup */}
        <div className="w-full max-w-[340px] mx-auto" style={anim(440, 700).style}>
          <div className="rounded-3xl p-5" style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)', boxShadow: 'var(--shadow-md)' }}>

            {/* Top bar */}
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                <span className="font-mono text-[12px]" style={{ color: 'var(--fg-faint)' }}>{fmt(elapsed)}</span>
              </div>
              <span className="text-[11px]" style={{ color: 'var(--fg-faint)' }}>Microeconomics</span>
            </div>

            {/* Live transcript */}
            <p className="text-[12px] font-mono mb-4 leading-relaxed" style={{ color: 'var(--fg-muted)' }}>
              &ldquo;...so the{' '}
              <span
                className="transition-colors duration-300"
                style={{ color: termHighlighted ? 'var(--accent)' : 'inherit' }}
              >
                elasticity of demand
              </span>
              {' '}here refers to...&rdquo;
            </p>

            {/* Term card */}
            <div
              className="rounded-2xl p-4 mb-4"
              style={{
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                opacity: cardVisible ? 1 : 0,
                transform: cardVisible ? 'translateY(0)' : 'translateY(10px)',
                transition: `opacity 0.38s ${SPRING}, transform 0.38s ${SPRING}`,
                pointerEvents: cardVisible ? 'auto' : 'none',
              }}
            >
              <div className="flex items-start gap-3">
                <div
                  className="w-[3px] rounded-full shrink-0"
                  style={{ alignSelf: 'stretch', minHeight: 48, background: 'var(--accent-solid)' }}
                />
                <div>
                  <p className="text-[10px] font-bold tracking-[0.18em] uppercase mb-1.5" style={{ color: 'var(--accent)', opacity: 0.7 }}>
                    Just detected
                  </p>
                  <p className="text-[14px] font-semibold mb-1" style={{ color: 'var(--fg)' }}>
                    Elasticity of Demand
                  </p>
                  <p className="text-[12px] leading-relaxed" style={{ color: 'var(--fg-muted)' }}>
                    How sensitive consumer demand is to a change in price or income.
                  </p>
                </div>
              </div>
            </div>

            {/* Waveform */}
            <div className="flex items-end gap-[3px] h-10 px-1">
              {BARS.map((h, i) => (
                <div
                  key={i}
                  className="flex-1 rounded-full"
                  style={{
                    height: `${h}px`,
                    transformOrigin: 'bottom',
                    background: `rgba(var(--accent-rgb), ${(0.22 + (h / 42) * 0.58).toFixed(2)})`,
                    animation: `equalizer ${0.9 + (i % 5) * 0.15}s ease-in-out ${i * 55}ms infinite alternate`,
                  }}
                />
              ))}
            </div>
          </div>
        </div>

      </section>

      {/* ── Features ── */}
      <section id="features" ref={featuresRef.ref} className="relative z-10 px-6 sm:px-12 py-28 max-w-6xl mx-auto">
        <h2
          className="text-[30px] sm:text-[42px] font-bold tracking-tight text-center mb-14 leading-tight"
          style={{ color: 'var(--fg)', ...scrollAnim(featuresRef.visible, 0).style }}
        >
          Everything you need.{' '}
          <span style={{ color: 'var(--fg-muted)', fontWeight: 400 }}>All built in.</span>
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">

          <div
            className="sm:col-span-2 rounded-2xl p-7 transition-colors duration-200"
            style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent-border)', ...scrollAnim(featuresRef.visible, 60).style }}
          >
            <div className="w-9 h-9 rounded-xl flex items-center justify-center mb-6" style={{ background: 'var(--accent-icon-bg)', color: 'var(--accent)', border: '1px solid var(--accent-border)' }}>
              <MicIcon />
            </div>
            <p className="text-[18px] font-bold mb-2.5" style={{ color: 'var(--fg)' }}>{FEATURES[0].title}</p>
            <p className="text-[14px] leading-relaxed max-w-md" style={{ color: 'var(--fg-muted)' }}>{FEATURES[0].body}</p>
          </div>

          {[FEATURES[1], FEATURES[2], FEATURES[3], FEATURES[5]].map((feat, i) => (
            <div
              key={feat.title}
              className="rounded-2xl p-6 transition-colors duration-200"
              style={{ background: 'var(--surface)', border: '1px solid var(--border)', ...scrollAnim(featuresRef.visible, 120 + i * 60).style }}
            >
              <div className="w-9 h-9 rounded-xl flex items-center justify-center mb-5" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', color: 'var(--fg-muted)' }}>
                {i === 0 ? <BookIcon /> : i === 1 ? <CardIcon /> : i === 2 ? <SummaryIcon /> : <HistoryIconFeat />}
              </div>
              <p className="text-[15px] font-semibold mb-2" style={{ color: 'var(--fg)' }}>{feat.title}</p>
              <p className="text-[13px] leading-relaxed" style={{ color: 'var(--fg-muted)' }}>{feat.body}</p>
            </div>
          ))}

          <div
            className="sm:col-span-2 rounded-2xl p-7 transition-colors duration-200"
            style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent-border)', ...scrollAnim(featuresRef.visible, 300).style }}
          >
            <div className="flex items-center justify-between mb-6">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: 'var(--accent-icon-bg)', color: 'var(--accent)', border: '1px solid var(--accent-border)' }}>
                <ImportIcon />
              </div>
              <NewTag />
            </div>
            <p className="text-[18px] font-bold mb-2.5" style={{ color: 'var(--fg)' }}>{FEATURES[4].title}</p>
            <p className="text-[14px] leading-relaxed max-w-md" style={{ color: 'var(--fg-muted)' }}>{FEATURES[4].body}</p>
          </div>

          <div
            className="rounded-2xl p-6 transition-colors duration-200"
            style={{ background: 'var(--surface)', border: '1px solid var(--border)', ...scrollAnim(featuresRef.visible, 340).style }}
          >
            <div className="flex items-center justify-between mb-5">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', color: 'var(--fg-muted)' }}>
                <NotionIconFeat />
              </div>
              <NewTag />
            </div>
            <p className="text-[15px] font-semibold mb-2" style={{ color: 'var(--fg)' }}>{FEATURES[6].title}</p>
            <p className="text-[13px] leading-relaxed" style={{ color: 'var(--fg-muted)' }}>{FEATURES[6].body}</p>
          </div>

          <div
            className="sm:col-span-2 rounded-2xl p-7 transition-colors duration-200"
            style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent-border)', ...scrollAnim(featuresRef.visible, 380).style }}
          >
            <div className="flex items-center justify-between mb-6">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: 'var(--accent-icon-bg)', color: 'var(--accent)', border: '1px solid var(--accent-border)' }}>
                <QuizIconFeat />
              </div>
              <NewTag />
            </div>
            <p className="text-[18px] font-bold mb-2.5" style={{ color: 'var(--fg)' }}>{FEATURES[7].title}</p>
            <p className="text-[14px] leading-relaxed max-w-md" style={{ color: 'var(--fg-muted)' }}>{FEATURES[7].body}</p>
          </div>

        </div>
      </section>

      {/* ── How it works ── */}
      <section ref={stepsRef.ref} className="relative z-10 px-6 sm:px-12 py-28 max-w-2xl mx-auto">
        <p
          className="text-[10px] font-bold tracking-[0.2em] uppercase mb-4 text-center"
          style={{ color: 'var(--fg-faint)', ...scrollAnim(stepsRef.visible, 0).style }}
        >
          How it works
        </p>
        <h2
          className="text-[30px] sm:text-[42px] font-bold tracking-tight text-center mb-16 leading-tight"
          style={{ color: 'var(--fg)', ...scrollAnim(stepsRef.visible, 80).style }}
        >
          Record, import, or paste a link.{' '}
          <span style={{ color: 'var(--fg-muted)', fontWeight: 400 }}>Demist handles the rest.</span>
        </h2>
        <div>
          {STEPS.map(({ n, title, body }, i) => (
            <div
              key={n}
              className="flex gap-6 py-8 last:border-0 group"
              style={{ borderBottom: '1px solid var(--border)', ...scrollAnim(stepsRef.visible, 160 + i * 100).style }}
            >
              <span className="text-[13px] font-bold tabular-nums pt-0.5 w-8 shrink-0 transition-colors duration-300" style={{ color: 'var(--accent)', opacity: 0.4 }}>
                {n}
              </span>
              <div>
                <p className="text-[17px] font-semibold mb-2 leading-snug" style={{ color: 'var(--fg)' }}>{title}</p>
                <p className="text-[14px] leading-relaxed" style={{ color: 'var(--fg-muted)' }}>{body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ── Windows app ──
          Above the extension section on purpose: this is a shipped, installable
          product and the extension is still a load-unpacked beta. Claims here
          are deliberately narrow - transcription running locally is true and
          tested, "works offline" is not (the app loads its interface from
          demist.app), and that distinction got a Store submission rejected
          once already. */}
      <section id="windows" ref={winRef.ref} className="relative z-10 px-6 sm:px-12 py-28 max-w-3xl mx-auto text-center">
        <p className="text-[10px] font-bold tracking-[0.2em] uppercase mb-4" style={{ color: 'var(--fg-faint)', ...scrollAnim(winRef.visible, 0).style }}>
          Windows app
        </p>
        <h2
          className="text-[30px] sm:text-[42px] font-bold tracking-tight mb-4 leading-tight"
          style={{ color: 'var(--fg)', ...scrollAnim(winRef.visible, 80).style }}
        >
          Now on the Microsoft Store.{' '}
          <span style={{ color: 'var(--fg-muted)', fontWeight: 400 }}>Transcribed on your own machine.</span>
        </h2>
        <p
          className="text-[15px] leading-relaxed mb-10 max-w-[490px] mx-auto"
          style={{ color: 'var(--fg-muted)', ...scrollAnim(winRef.visible, 160).style }}
        >
          The desktop app runs speech recognition locally, on your computer&apos;s own processor. Your lecture audio is never uploaded, not to us and not to anyone else. Install it once and record straight from your laptop.
        </p>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3" style={scrollAnim(winRef.visible, 240).style}>
          <a
            href={MS_STORE_URL}
            target="_blank" rel="noopener noreferrer"
            onClick={() => capture('ms_store_clicked', { placement: 'section' })}
            className="flex items-center gap-2.5 px-6 py-3.5 rounded-2xl text-white font-semibold text-[15px] transition-all active:scale-[0.97] hover:brightness-[1.1]"
            style={{ background: 'var(--accent-solid)' }}
          >
            <WindowsIcon />
            Get it on the Microsoft Store
          </a>
          <button
            onClick={cta}
            className="px-6 py-3.5 rounded-2xl text-[15px] font-medium transition-all active:scale-[0.97]"
            style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--fg-muted)' }}
          >
            Or use it in your browser
          </button>
        </div>

        <div
          className="mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[12px]"
          style={{ color: 'var(--fg-faint)', ...scrollAnim(winRef.visible, 320).style }}
        >
          <span>Free</span>
          <span aria-hidden>·</span>
          <span>Windows 10 &amp; 11</span>
          <span aria-hidden>·</span>
          <span>Audio stays on your device</span>
          <span aria-hidden>·</span>
          <span>No account required</span>
        </div>
      </section>

      {/* ── iPhone app ──
          Live on the App Store since 2026-11-05. Claims kept to what the app
          does: speech is recognised on the phone (it refuses to record rather
          than fall back to Apple's servers), but the words it explains are
          sent to Demist's server, so "audio stays on your phone" is the claim,
          not "nothing leaves it". No prices: the app has no in-app purchase. */}
      <section id="iphone" ref={iphoneRef.ref} className="relative z-10 px-6 sm:px-12 py-28 max-w-3xl mx-auto text-center">
        <p className="text-[10px] font-bold tracking-[0.2em] uppercase mb-4" style={{ color: 'var(--fg-faint)', ...scrollAnim(iphoneRef.visible, 0).style }}>
          iPhone app
        </p>
        <h2
          className="text-[30px] sm:text-[42px] font-bold tracking-tight mb-4 leading-tight"
          style={{ color: 'var(--fg)', ...scrollAnim(iphoneRef.visible, 80).style }}
        >
          Now on the App Store.{' '}
          <span style={{ color: 'var(--fg-muted)', fontWeight: 400 }}>Your lecture, in your pocket.</span>
        </h2>
        <p
          className="text-[15px] leading-relaxed mb-10 max-w-[490px] mx-auto"
          style={{ color: 'var(--fg-muted)', ...scrollAnim(iphoneRef.visible, 160).style }}
        >
          Put your phone on the desk and press record. Speech is turned into text on the phone itself, unfamiliar words are explained as they come up, and it keeps listening with the screen locked. Your glossary and flashcards are the same ones you see on your laptop.
        </p>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3" style={scrollAnim(iphoneRef.visible, 240).style}>
          <a
            href={APP_STORE_URL}
            target="_blank" rel="noopener noreferrer"
            onClick={() => capture('app_store_clicked', { placement: 'section' })}
            className="flex items-center gap-2.5 px-6 py-3.5 rounded-2xl text-white font-semibold text-[15px] transition-all active:scale-[0.97] hover:brightness-[1.1]"
            style={{ background: 'var(--accent-solid)' }}
          >
            <AppleIcon />
            Get it on the App Store
          </a>
        </div>
        <div
          className="mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[12px]"
          style={{ color: 'var(--fg-faint)', ...scrollAnim(iphoneRef.visible, 320).style }}
        >
          <span>Free</span>
          <span aria-hidden>·</span>
          <span>iPhone, iOS 16.4 or later</span>
          <span aria-hidden>·</span>
          <span>Audio stays on your phone</span>
          <span aria-hidden>·</span>
          <span>Records with the screen locked</span>
        </div>
      </section>

      {/* ── Mac app ──
          Beta, called that in the label and the CTA copy, not just implied.
          Links to the support page's install guide rather than a direct
          .dmg, unlike the Windows Store button above: the build is
          unsigned/ad-hoc (no Apple Developer Program membership yet - see
          desktop/MACOS_BUILD_PLAN.md section 5), so Gatekeeper blocks it on
          first launch, and handing someone a file with no explanation of
          that reads as a broken download, not a beta. */}
      <section id="mac" ref={macRef.ref} className="relative z-10 px-6 sm:px-12 py-28 max-w-3xl mx-auto text-center">
        <p className="text-[10px] font-bold tracking-[0.2em] uppercase mb-4" style={{ color: 'var(--fg-faint)', ...scrollAnim(macRef.visible, 0).style }}>
          Mac app · Beta
        </p>
        <h2
          className="text-[30px] sm:text-[42px] font-bold tracking-tight mb-4 leading-tight"
          style={{ color: 'var(--fg)', ...scrollAnim(macRef.visible, 80).style }}
        >
          Now in beta for Apple Silicon.{' '}
          <span style={{ color: 'var(--fg-muted)', fontWeight: 400 }}>Same transcription, on your own computer.</span>
        </h2>
        <p
          className="text-[15px] leading-relaxed mb-10 max-w-[490px] mx-auto"
          style={{ color: 'var(--fg-muted)', ...scrollAnim(macRef.visible, 160).style }}
        >
          The same locally-run transcription, term detection, and translation as the Windows app, now on M1 and newer Macs. It&apos;s early: the build isn&apos;t notarized yet, so macOS shows a security warning the first time you open it. The install guide below walks through it - it takes one extra step, not a workaround.
        </p>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3" style={scrollAnim(macRef.visible, 240).style}>
          <a
            href={MAC_SUPPORT_URL}
            onClick={() => capture('mac_install_guide_clicked', { placement: 'section' })}
            className="flex items-center gap-2.5 px-6 py-3.5 rounded-2xl text-white font-semibold text-[15px] transition-all active:scale-[0.97] hover:brightness-[1.1]"
            style={{ background: 'var(--accent-solid)' }}
          >
            <AppleIcon />
            Get the Mac beta
          </a>
          <button
            onClick={cta}
            className="px-6 py-3.5 rounded-2xl text-[15px] font-medium transition-all active:scale-[0.97]"
            style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--fg-muted)' }}
          >
            Or use it in your browser
          </button>
        </div>

        <div
          className="mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[12px]"
          style={{ color: 'var(--fg-faint)', ...scrollAnim(macRef.visible, 320).style }}
        >
          <span>Free</span>
          <span aria-hidden>·</span>
          <span>Apple Silicon (M1 or newer)</span>
          <span aria-hidden>·</span>
          <span>Audio stays on your device</span>
          <span aria-hidden>·</span>
          <span>Beta - unsigned build, one extra install step</span>
        </div>
      </section>

      {/* ── FAQ & Troubleshooting ── */}
      <section id="faq" ref={faqRef.ref} className="relative z-10 px-6 sm:px-12 py-28 max-w-3xl mx-auto">
        <p
          className="text-[10px] font-bold tracking-[0.2em] uppercase mb-4 text-center"
          style={{ color: 'var(--fg-faint)', ...scrollAnim(faqRef.visible, 0).style }}
        >
          FAQ & Troubleshooting
        </p>
        <h2
          className="text-[30px] sm:text-[42px] font-bold tracking-tight text-center mb-16 leading-tight"
          style={{ color: 'var(--fg)', ...scrollAnim(faqRef.visible, 80).style }}
        >
          Common questions.{' '}
          <span style={{ color: 'var(--fg-muted)', fontWeight: 400 }}>Answered.</span>
        </h2>
        <div>
          {FAQS.map((faq, i) => (
            <FaqItem key={faq.q} q={faq.q} a={faq.a} visible={faqRef.visible} delay={160 + i * 50} />
          ))}
        </div>
      </section>

      {/* ── Final CTA ── */}
      <section ref={ctaRef.ref} className="relative z-10 px-6 py-36 text-center">
        <h2
          className="text-[34px] sm:text-[52px] font-bold tracking-tight mb-4 leading-[1.08] max-w-lg mx-auto"
          style={{ color: 'var(--fg)', ...scrollAnim(ctaRef.visible, 0).style }}
        >
          Start your next lecture
          <br />already ahead.
        </h2>
        <p
          className="text-[16px] mb-10"
          style={{ color: 'var(--fg-muted)', ...scrollAnim(ctaRef.visible, 100).style }}
        >
          {appFirst ? 'Free, with no limit on how much you record.' : 'Free to use. Works in your browser.'}
        </p>
        <div style={scrollAnim(ctaRef.visible, 180).style}>
          {appFirst ? (
            <>
              <a
                href={MS_STORE_URL}
                target="_blank" rel="noopener noreferrer"
                onClick={() => capture('ms_store_clicked', { placement: 'final_main' })}
                className="inline-flex items-center gap-2.5 px-10 py-5 rounded-2xl text-white font-semibold text-[16px] transition-all duration-200 active:scale-[0.97] select-none"
                style={{ background: 'var(--accent-solid)' }}
              >
                <WindowsIcon />
                Get the free Windows app
              </a>
              <BrowserInstead onClick={() => browserInstead('final')} className="mt-4" />
            </>
          ) : (
          <button
            onClick={cta}
            className="px-10 py-5 rounded-2xl text-white font-semibold text-[16px] transition-all duration-200 active:scale-[0.97] select-none"
            style={{ background: 'var(--accent-solid)' }}
          >
            {authed ? 'Open app →' : 'Get started free →'}
          </button>
          )}
        </div>

        {/* ── Pro waitlist ──
            Sits under the main CTA on purpose: "get started free" is still the
            action we want from most visitors, and this must not compete with
            it. No account needed to join. */}
        <div
          id="pro-waitlist"
          className="mt-14 pt-10 mx-auto max-w-md"
          // scrollMarginTop clears the fixed banner, so jumping here from it
          // does not land with the heading tucked underneath.
          style={{ borderTop: '1px solid var(--border)', scrollMarginTop: '72px' }}
        >
          {PRO_LIVE ? (
            <>
              <p className="text-[13px] font-semibold mb-1.5">
                Demist Pro is here{proPriceText ? ` · ${proPriceText}/mo` : ''}
              </p>
              <p className="text-[13px] mb-4 leading-relaxed" style={{ color: 'var(--fg-muted)' }}>
                Full notes for every lecture, every lecture from your term kept and sorted by
                module, listening back to your lectures in the Windows app, recording in the browser
                with no limit and Anki export. New accounts get Pro free for their first 7 days,
                with no card; browser recordings are up to 10 minutes each until you subscribe. Live
                definitions, your glossary, flashcards and 3 sets of lecture
                notes a month stay free.
              </p>
              <button
                onClick={cta}
                className="px-6 py-3 rounded-2xl font-semibold text-[14px] text-white transition-all duration-200 active:scale-[0.97] whitespace-nowrap"
                style={{ background: 'var(--accent-solid)' }}
              >
                {authed ? 'Upgrade to Pro →' : 'Get started →'}
              </button>
            </>
          ) : (
            <>
              <p className="text-[13px] font-semibold mb-1.5">Demist Pro is coming</p>
              <p className="text-[13px] mb-4 leading-relaxed" style={{ color: 'var(--fg-muted)' }}>
                Longer lectures, unlimited flashcard exports and priority on new features.
                Join the waitlist and we&apos;ll email you once, when it&apos;s ready.
              </p>
              {waitState === 'sent' || waitState === 'already' ? (
                <div>
                  <p className="text-[14px] font-medium mb-1.5" style={{ color: 'var(--accent)' }}>
                    {waitState === 'already' ? 'You’re already on the list.' : 'Check your inbox.'}
                  </p>
                  <p className="text-[13px] leading-relaxed" style={{ color: 'var(--fg-muted)' }}>
                    {waitState === 'already'
                      ? 'Nothing more to do. We’ll be in touch when Pro is ready.'
                      : 'We’ve sent a confirmation link to that address. Click it and your place is saved. It can take a minute to arrive, and it’s worth a look in spam.'}
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="email"
                      value={waitEmail}
                      onChange={e => { setWaitEmail(e.target.value); if (waitState === 'error') setWaitState('idle') }}
                      onKeyDown={e => { if (e.key === 'Enter') joinWaitlist() }}
                      placeholder="your@email.com"
                      aria-label="Email address for the Pro waitlist"
                      className="flex-1 rounded-2xl px-4 py-3 text-[14px] focus:outline-none"
                      style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--fg)' }}
                    />
                    <button
                      onClick={joinWaitlist}
                      disabled={waitState === 'saving' || !waitEmail.trim()}
                      className="px-6 py-3 rounded-2xl font-semibold text-[14px] transition-all duration-200 active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                      style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', color: 'var(--fg)' }}
                    >
                      {waitState === 'saving' ? 'Joining…' : 'Join the waitlist'}
                    </button>
                  </div>
                  {waitState === 'error' && (
                    <p className="text-[12px] mt-2" style={{ color: '#ef4444' }}>
                      That didn&apos;t work. Check the address and try again.
                    </p>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </section>

      {/* ── Graceful Minds ──
          Demist is Graceful Minds, so this is their logo and slogan on its own,
          not a block explaining a relationship. 300px keeps the slogan
          lettering readable; the logo itself links to their site. */}
      <section id="graceful-minds" className="relative z-10 px-6 py-16 sm:py-24 flex justify-center">
        <GracefulMindsLogo width={300} />
      </section>

      {/* ── Guides ──
          Plain links to every subject, comparison and how-to page. Without
          these the pages were reachable only through the sitemap, and
          internal links are much of how search engines (and the assistants
          that read them) judge what a page is about. Rendered on the server
          like the rest of this component, so crawlers see them. */}
      <nav aria-label="Guides" className="relative z-10 px-6 sm:px-12 pt-10 pb-2 text-[12px] leading-relaxed" style={{ borderTop: '1px solid var(--border)', color: 'var(--fg-faint)' }}>
        <p className="mb-2">
          <span className="font-semibold">Demist for </span>
          {NEED_PAGES.map((p, i) => (
            <span key={p.slug}>
              <a href={`/for/${p.slug}`} className="underline-offset-2 hover:underline">{p.audience}</a>
              {i < NEED_PAGES.length - 1 ? ' · ' : ''}
            </span>
          ))}
        </p>
        <p className="mb-2">
          <span className="font-semibold">Demist for </span>
          {SUBJECT_PAGES.map((p, i) => (
            <span key={p.slug}>
              <a href={`/for/${p.slug}`} className="underline-offset-2 hover:underline">{p.audience}</a>
              {i < SUBJECT_PAGES.length - 1 ? ' · ' : ''}
            </span>
          ))}
        </p>
        <p>
          <span className="font-semibold">Compare </span>
          {COMPARE_PAGES.map(p => (
            <span key={p.slug}>
              <a href={`/compare/${p.slug}`} className="underline-offset-2 hover:underline">Demist vs {p.name}</a>
              {' · '}
            </span>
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
            <span key={p.slug}>
              {i > 0 && ' · '}
              <a href={`/best/${p.slug}`} className="underline-offset-2 hover:underline">{p.linkText ?? `for ${p.audience}`}</a>
            </span>
          ))}
        </p>
        <div className="mt-2"><LanguageLinks current="en" /></div>
      </nav>

      {/* ── Footer ── */}
      <footer className="relative z-10 px-6 sm:px-12 py-8 flex items-center justify-between gap-4" style={{ borderTop: '1px solid var(--border)' }}>
        <BrandMark />
        <div className="flex items-center gap-5">
          <a href="/about" className="text-[12px] transition-colors" style={{ color: 'var(--fg-faint)' }}>About Us</a>
          <a href="/support" className="text-[12px] transition-colors" style={{ color: 'var(--fg-faint)' }}>Support</a>
          <a href="/privacy" className="text-[12px] transition-colors" style={{ color: 'var(--fg-faint)' }}>Privacy</a>
          <p className="text-[12px]" style={{ color: 'var(--fg-faint)' }}>© {new Date().getFullYear()} Graceful Minds</p>
        </div>
      </footer>
    </main>
  )
}

function MicIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" y1="19" x2="12" y2="22" />
    </svg>
  )
}

function BookIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    </svg>
  )
}

function CardIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="5" width="20" height="14" rx="3" />
      <line x1="2" y1="10" x2="22" y2="10" />
    </svg>
  )
}

// The Windows logo is four panes with a slight perspective skew - the top edge
// sits higher on the left than the right. Drawn as filled paths rather than
// four rects because that skew is the whole thing that makes it read as the
// logo and not as a generic grid icon.
function WindowsIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M2.4 5.6 10 4.5v7.1H2.4z" />
      <path d="M11.1 4.35 21.6 2.8v8.8h-10.5z" />
      <path d="M2.4 12.6H10v7.1L2.4 18.6z" />
      <path d="M11.1 12.6h10.5v8.8l-10.5-1.55z" />
    </svg>
  )
}

// The standard Apple glyph: body plus the notch bite top-right and the small
// leaf, both needed or it reads as a generic apple rather than the logo.
function AppleIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M16.365 1.43c0 1.14-.416 2.06-1.248 2.76-.832.7-1.813 1.09-2.86.99-.14-1.1.4-2.05 1.23-2.75.83-.7 1.9-1.06 2.878-1z" />
      <path d="M20.5 17.14c-.55 1.27-.81 1.84-1.52 2.96-.99 1.56-2.39 3.5-4.12 3.52-1.54.02-1.94-1-4.02-.99-2.08.01-2.52 1.01-4.06.99-1.73-.02-3.06-1.77-4.05-3.33C.35 16.9-.35 12.24 1.02 9.06c.78-1.82 2.18-2.98 3.71-3 1.47-.02 2.85.99 3.75.99.9 0 2.58-1.22 4.35-1.04.74.03 2.82.3 4.15 2.24-.11.07-2.48 1.45-2.46 4.32.03 3.44 3.02 4.58 3.05 4.6-.03.08-.48 1.63-1.57 2.97z" />
    </svg>
  )
}

function SummaryIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
      <line x1="10" y1="9" x2="8" y2="9" />
    </svg>
  )
}

function ImportIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="8 17 12 21 16 17" />
      <line x1="12" y1="12" x2="12" y2="21" />
      <path d="M20.88 18.09A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.29" />
    </svg>
  )
}

function NotionIconFeat() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <path d="M4.459 4.208c.746.606 1.026.56 2.428.466l13.215-.793c.28 0 .047-.28-.046-.326L17.86 1.968c-.42-.326-.981-.7-2.055-.607L3.01 2.295c-.466.046-.56.28-.374.466zm.793 3.08v13.904c0 .747.373 1.027 1.214.98l14.523-.84c.841-.046.935-.56.935-1.167V6.354c0-.606-.233-.933-.748-.887l-15.177.887c-.56.047-.747.327-.747.933zm14.337.745c.093.42 0 .84-.42.888l-.7.14v10.264c-.608.327-1.168.514-1.635.514-.748 0-.935-.234-1.495-.933l-4.577-7.186v6.952L12.21 19s0 .84-1.168.84l-3.222.186c-.093-.186 0-.653.327-.746l.84-.233V9.854L7.822 9.76c-.094-.42.14-1.026.793-1.073l3.456-.233 4.764 7.279v-6.44l-1.215-.139c-.093-.514.28-.887.747-.933z" />
    </svg>
  )
}

function QuizIconFeat() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  )
}
function HistoryIconFeat() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <polyline points="12 7 12 12 15 15" />
    </svg>
  )
}

function FaqItem({ q, a, visible, delay }: { q: string; a: string; visible: boolean; delay: number }) {
  const [open, setOpen] = useState(false)
  return (
    <div
      className="py-5 last:border-0"
      style={{ borderBottom: '1px solid var(--border)', ...scrollAnim(visible, delay).style }}
    >
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-start justify-between gap-4 text-left"
      >
        <span className="text-[16px] font-semibold leading-snug" style={{ color: 'var(--fg)' }}>{q}</span>
        <span
          className="shrink-0 mt-0.5"
          style={{
            color: 'var(--fg-faint)',
            transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
            transition: `transform 320ms ${SPRING}`,
          }}
        >
          <ChevronIcon />
        </span>
      </button>
      {/* grid-template-rows 0fr→1fr is the cleanest way to animate unknown heights */}
      <div
        style={{
          display: 'grid',
          gridTemplateRows: open ? '1fr' : '0fr',
          transition: `grid-template-rows 340ms ${SPRING}`,
        }}
      >
        <div style={{ overflow: 'hidden', minHeight: 0 }}>
          <p
            className="mt-3 pb-1 text-[14px] leading-relaxed"
            style={{
              color: 'var(--fg-muted)',
              opacity: open ? 1 : 0,
              transition: open
                ? `opacity 260ms ease 100ms`
                : `opacity 160ms ease 0ms`,
            }}
          >
            {a}
          </p>
        </div>
      </div>
    </div>
  )
}

function ChevronIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="6 9 12 15 18 9" />
    </svg>
  )
}

function NewTag() {
  return (
    <span className="text-[10px] font-bold tracking-[0.1em] rounded-full px-2 py-0.5 uppercase" style={{ color: 'var(--accent)', background: 'var(--accent-soft)', border: '1px solid var(--accent-border)' }}>
      New
    </span>
  )
}

function ThemeToggle() {
  const { theme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  if (!mounted) return <div className="w-8 h-8" />
  const isDark = theme === 'dark'
  return (
    <button
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      className="w-8 h-8 flex items-center justify-center rounded-lg transition-colors"
      style={{ background: 'var(--surface)', color: 'var(--fg-muted)' }}
    >
      {isDark ? (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="5" />
          <line x1="12" y1="1" x2="12" y2="3" /><line x1="12" y1="21" x2="12" y2="23" />
          <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" /><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
          <line x1="1" y1="12" x2="3" y2="12" /><line x1="21" y1="12" x2="23" y2="12" />
          <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" /><line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
        </svg>
      ) : (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      )}
    </button>
  )
}

