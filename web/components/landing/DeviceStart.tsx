'use client'

// One definition of "where does the main button go" for the home page, the
// /for pages and the home pages in other languages. Wrap a page in
// LandingProvider, then use the pieces below anywhere inside it, including
// from server-rendered markup. The provider also owns the sample lecture and
// the fixed button on phones.

import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import { capture } from '@/lib/analytics'
import { APP_STORE_URL, MAC_SUPPORT_URL, MS_STORE_URL } from '@/lib/links'
import { detectDesktopPlatform } from '@/lib/platform'
import { isElectronNative } from '@/lib/electronNative'
import { SampleLecture, type SampleCopy } from '@/components/SampleLecture'
import { AppleIcon, WindowsIcon } from '@/components/landing/icons'

type Device = 'windows' | 'iphone' | 'mac' | 'other'

export interface DeviceLabels {
  open: string        // signed in already
  iphone: string
  browser: string
  instead: string     // under the iPhone button: use the browser instead
  note: string        // under the main button when it opens the browser
  appNote: string     // the same line when it opens the App Store
}
const EN: DeviceLabels = {
  open: 'Open Demist',
  iphone: 'Get the free iPhone app',
  browser: 'Start free in your browser',
  instead: 'Use it in your browser instead',
  note: 'Free plan. No card needed.',
  appNote: 'Free plan. No card needed.',
}
// Only English pages ever offer the Windows app.
// The iPhone app hears lectures in these page languages (mobile/lib/prefs.tsx).
// The others start in the browser, which understands them.
const IPHONE_HEARS = new Set(['fr', 'nl', 'de', 'es', 'it', 'pt'])
const EN_WINDOWS = 'Get the free Windows app'
const EN_WINDOWS_INSTEAD = 'Can’t install it, or lectures not in English? Use your browser'

interface Landing {
  authed: boolean
  device: Device
  app: 'windows' | 'iphone' | null
  native: boolean
  label: string
  labels: DeviceLabels
  /** Which page this is, sent with every event. Empty on the home page. */
  extra: Record<string, string>
  openBrowser: (placement: string) => void
  start: (placement: string) => void
  play: (from: string) => void
  setHero: (el: HTMLElement | null) => void
}
const Context = createContext<Landing | null>(null)

export function useLanding(): Landing {
  const value = useContext(Context)
  if (!value) throw new Error('useLanding needs a LandingProvider')
  return value
}

export function LandingProvider({ page, locale, labels = EN, sample, children }: {
  /** Slug of an English page other than the home page. */
  page?: string
  /** A page in another language: never offers the Windows app. */
  locale?: string
  labels?: DeviceLabels
  sample?: SampleCopy
  children: React.ReactNode
}) {
  const router = useRouter()
  const [authed, setAuthed] = useState(false)
  // Windows on the server and first paint, because most visitors are, then
  // whatever this device is.
  const [device, setDevice] = useState<Device>('windows')
  const [english, setEnglish] = useState(true)
  const [native, setNative] = useState(false)
  const [demo, setDemo] = useState<string | null>(null)
  const [hero, setHero] = useState<HTMLElement | null>(null)
  const [pastHero, setPastHero] = useState(false)

  useEffect(() => {
    const ua = navigator.userAgent
    // Already inside the Windows app: never offer to install it again.
    const inApp = isElectronNative()
    const desktop = inApp ? null : detectDesktopPlatform()
    // An iPad says it is a Mac, but a Mac has no touch screen. The Mac app
    // would not run there.
    const iPad = desktop === 'mac' && navigator.maxTouchPoints > 1
    setNative(inApp)
    setDevice(/iPhone|iPod/.test(ua) ? 'iphone' : iPad ? 'other' : desktop ?? 'other')
    setEnglish(/^en\b/i.test(navigator.language || 'en'))
    // getSession() reads the cookie; getUser() can take seconds on a cold start.
    createClient().auth.getSession().then(({ data }) => { if (data.session) setAuthed(true) })
  }, [])

  useEffect(() => {
    if (!hero) return
    const obs = new IntersectionObserver(([e]) => setPastHero(!e.isIntersecting && e.boundingClientRect.top < 0))
    obs.observe(hero)
    return () => obs.disconnect()
  }, [hero])

  // The app comes first on Windows (owner decision 2026-12-24) and iPhone
  // (2026-12-26): recording there costs nothing per hour and has no limit.
  // The Windows app understands English only, so another browser language, or
  // a page in another language, starts in the browser there, as does every
  // other device. The Mac build is an unsigned beta, so it is only a link.
  const app = authed ? null : (device === 'iphone' && (!locale || IPHONE_HEARS.has(locale))) || (device === 'windows' && english && !locale) ? device : null
  const label = authed ? labels.open : app === 'windows' ? EN_WINDOWS : app === 'iphone' ? labels.iphone : labels.browser
  const extra: Record<string, string> = page ? { page } : locale ? { site_language: locale } : {}

  const openBrowser = (placement: string) => {
    capture('get_started_clicked', { placement, ...extra })
    router.push(authed ? '/dashboard' : '/login')
  }
  const start = (placement: string) => {
    if (!app) return openBrowser(placement)
    capture(app === 'windows' ? 'ms_store_clicked' : 'app_store_clicked', { placement, ...extra })
    // On the phone, leaving this tab is what opens the App Store itself.
    if (app === 'iphone') window.location.href = APP_STORE_URL
    else window.open(MS_STORE_URL, '_blank', 'noopener,noreferrer')
  }
  const play = (from: string) => { capture('home_sample_clicked', { from, ...extra }); setDemo(from) }
  const setHeroStable = useCallback((el: HTMLElement | null) => setHero(el), [])

  return (
    <Context.Provider value={{ authed, device, app, native, label, labels, extra, openBrowser, start, play, setHero: setHeroStable }}>
      {children}
      {/* ── Phone button ── only once the main one has scrolled away. */}
      {pastHero && !demo && (
        <div className="sm:hidden fixed inset-x-0 bottom-0 z-40 px-4 pt-3" style={{ background: 'var(--mobile-nav-bg)', borderTop: '1px solid var(--border)', paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
          <MainButton placement="sticky" className="w-full" />
        </div>
      )}
      {demo && (
        <SampleLecture
          source={`${page ?? locale ?? 'home'}_${demo}`}
          copy={sample}
          recordLabel={label}
          onClose={() => setDemo(null)}
          onRecord={() => { setDemo(null); start('sample') }}
        />
      )}
    </Context.Provider>
  )
}

/** The main button. A real link, so it works before the page has loaded. */
export function MainButton({ placement, className = '' }: { placement: string; className?: string }) {
  const { app, authed, label, labels, extra } = useLanding()
  const cls = `inline-flex items-center justify-center text-center gap-2.5 px-8 py-4 rounded-2xl bg-brand-600 hover:brightness-[1.1] text-white font-semibold text-[16px] ${labels === EN ? 'whitespace-nowrap' : ''} transition-[filter,transform] duration-200 active:scale-[0.97] select-none ${className}`
  return app ? (
    <a
      href={app === 'windows' ? MS_STORE_URL : APP_STORE_URL}
      target={app === 'windows' ? '_blank' : undefined}
      rel="noopener noreferrer"
      onClick={() => capture(app === 'windows' ? 'ms_store_clicked' : 'app_store_clicked', { placement, ...extra })}
      className={cls}
    >
      {app === 'windows' ? <WindowsIcon /> : <AppleIcon />}{label}
    </a>
  ) : (
    <Link href={authed ? '/dashboard' : '/login'} prefetch={false} onClick={() => capture('get_started_clicked', { placement, ...extra })} className={cls}>
      {label}
    </Link>
  )
}

/** The way past an install, shown only where the main button is an install. */
export function BrowserInstead({ placement }: { placement: string }) {
  const { app, device, labels, extra } = useLanding()
  if (!app) return null
  return (
    <Link
      href="/login"
      prefetch={false}
      onClick={() => {
        capture('browser_instead_clicked', { placement, device, ...extra })
        capture('get_started_clicked', { placement, ...extra })
      }}
      className="inline-block text-[13px] leading-relaxed py-1 underline underline-offset-4 hover:opacity-70 transition-opacity"
      style={{ color: 'var(--fg-muted)' }}
    >
      {app === 'windows' ? EN_WINDOWS_INSTEAD : labels.instead}
    </Link>
  )
}

/** The line under the main button, true for wherever that button goes. */
export function StartNote({ className = '' }: { className?: string }) {
  const { app, labels } = useLanding()
  return <p className={`text-[13px] ${className}`} style={{ color: 'var(--fg-muted)' }}>{app ? labels.appNote : labels.note}</p>
}

/** Wraps the first main button, so the phone button knows when it is gone. */
export function HeroButtons({ children, className, style }: { children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  const { setHero } = useLanding()
  return <div ref={setHero} className={className} style={style}>{children}</div>
}

export function SampleButton({ from, className = '', children }: { from: string; className?: string; children: React.ReactNode }) {
  const { play } = useLanding()
  return (
    <button
      onClick={() => play(from)}
      className={`px-6 py-4 rounded-2xl inline-flex items-center justify-center gap-2.5 font-semibold text-[15px] transition-transform duration-200 active:scale-[0.97] select-none ${className}`}
      style={{ background: 'var(--surface)', border: '1px solid var(--border-strong)', color: 'var(--fg)' }}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="var(--accent)" className="shrink-0" aria-hidden><path d="M6 3.5v17l14-8.5z" /></svg>
      {children}
    </button>
  )
}

/** Header link on the pages in other languages. */
export function SignInLink({ children, className }: { children: React.ReactNode; className?: string }) {
  const { authed, labels, extra } = useLanding()
  return (
    <Link href={authed ? '/dashboard' : '/login'} prefetch={false} onClick={() => capture('get_started_clicked', { placement: 'header', ...extra })} className={className} style={{ color: 'var(--fg-muted)' }}>
      {authed ? labels.open : children}
    </Link>
  )
}

/** Quiet links to every other place Demist runs. English pages only. */
export function OtherPlatforms({ className = '' }: { className?: string }) {
  const { app, native, extra } = useLanding()
  if (native) return null
  const placement = 'other_platforms'
  const link = 'underline underline-offset-4 hover:opacity-70 transition-opacity'
  return (
    <p className={`text-[13px] leading-relaxed ${className}`} style={{ color: 'var(--fg-muted)' }}>
      Also on{' '}
      {app !== 'windows' && <><a href={MS_STORE_URL} target="_blank" rel="noopener noreferrer" onClick={() => capture('ms_store_clicked', { placement, ...extra })} className={link}>Windows (lectures in English)</a>{app === 'iphone' ? ' and ' : ', '}</>}
      {app !== 'iphone' && <><a href={APP_STORE_URL} target="_blank" rel="noopener noreferrer" onClick={() => capture('app_store_clicked', { placement, ...extra })} className={link}>iPhone</a>{' and '}</>}
      <a href={MAC_SUPPORT_URL} onClick={() => capture('mac_install_guide_clicked', { placement, ...extra })} className={link}>Mac (beta)</a>.
    </p>
  )
}
