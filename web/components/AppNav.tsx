'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useTheme } from 'next-themes'
import { useEntitlements } from '@/lib/entitlements'
import { useFeature } from '@/lib/useFeature'
import { PaywallModal } from '@/components/PaywallModal'
import { noSelling } from '@/lib/electronNative'
import { BrandMark } from '@/components/BrandMark'

const NAV = [
  { href: '/dashboard', label: 'Home',     icon: HomeIcon },
  { href: '/space',     label: 'My Space', icon: SpaceIcon },
  { href: '/study',     label: 'Study',    icon: StudyIcon },
  { href: '/glossary',  label: 'Glossary', icon: GlossaryIcon },
  { href: '/history',   label: 'History',  icon: HistoryIcon },
]

const DESKTOP_EXTRA = [
  { href: '/import',  label: 'Import' },
  { href: '/profile', label: 'Profile' },
  { href: '/stats',   label: 'Stats' },
]

const GROUPS_ITEM = {
  href: '/groups',
  label: 'Groups',
  desc: 'Share lecture notes with your course',
  icon: GroupsMenuIcon,
}

const MORE_ITEMS = [
  {
    href: '/import',
    label: 'Import',
    desc: 'Upload audio, slides, or a transcript',
    icon: ImportMenuIcon,
  },
  {
    href: '/profile',
    label: 'Profile',
    desc: 'Edit your course and year of study',
    icon: ProfileMenuIcon,
  },
  {
    href: '/stats',
    label: 'Stats',
    desc: 'Streaks, terms learned, and progress',
    icon: StatsMenuIcon,
  },
]

function isStudyActive(pathname: string) {
  return pathname === '/study' || pathname === '/flashcards' || pathname === '/quiz'
}

export function AppNav() {
  const pathname = usePathname()
  const [moreOpen, setMoreOpen] = useState(false)
  const groupsOn = useFeature('groups')
  const [upgradeOpen, setUpgradeOpen] = useState(false)
  const { isPro, loaded, source, daysLeft } = useEntitlements()
  // loaded gate: without it, a free AND a Pro user see the identical "not
  // Pro yet" flash for one render while the subscriptions row is still being
  // fetched, which is a worse look for a Pro user than just not showing it
  // for a beat.
  //
  // Trial and comped Pro show the pill too, as a countdown. Pro that ends on a
  // date nobody can see is Pro that lapses by surprise, and the lapse is the
  // decision moment (see ProExpiryNotice).
  const expiring = loaded && (source === 'trial' || source === 'comped') && daysLeft !== null
  const showUpgrade = loaded && (!isPro || expiring) && !noSelling()
  const pillLabel = expiring ? `Pro · ${daysLeft === 1 ? '1 day' : `${daysLeft} days`} left` : 'Upgrade'

  // Close More sheet on route change
  useEffect(() => { setMoreOpen(false) }, [pathname])

  return (
    <>
      {/* ── Mobile: theme toggle + upgrade pill fixed top-right ── */}
      <div className="sm:hidden fixed top-3 right-4 z-50 flex items-center gap-2">
        {showUpgrade && <UpgradePill onClick={() => setUpgradeOpen(true)} compact label={pillLabel} />}
        <ThemeToggle />
      </div>

      {/* ── Desktop top nav ── */}
      <nav
        className="hidden sm:flex fixed top-0 inset-x-0 h-14 z-40 items-center px-5 gap-5 lg:px-8 lg:gap-8 backdrop-blur-xl"
        style={{ background: 'var(--nav-bg)', borderBottom: '1px solid var(--border)' }}
      >
        <Link
          href="/dashboard"
          aria-label="Demist by Graceful Minds, home"
          className="shrink-0 lg:mr-2 active:scale-[0.97] transition-transform duration-150"
        >
          <BrandMark />
        </Link>

        {/* Labels never wrap: in a small desktop window (~900px) "My Space"
            broke onto two lines. Below that the row scrolls sideways
            instead of squashing, so Groups sits early enough to stay in view. */}
        <div className="flex items-center gap-5 lg:gap-8 min-w-0 overflow-x-auto [scrollbar-width:none]">
        {[...NAV.slice(0, 3), ...(groupsOn ? [GROUPS_ITEM] : []), ...NAV.slice(3), ...DESKTOP_EXTRA].map(({ href, label }) => {
          const active = href === '/study' ? isStudyActive(pathname) : pathname === href || (href === '/groups' && pathname.startsWith('/groups/'))
          return (
            <Link
              key={href}
              href={href}
              className="flex items-center h-14 shrink-0 whitespace-nowrap border-b-[2px] text-[14px] font-medium transition-all"
              style={active
                ? { color: 'var(--fg)', borderColor: 'var(--accent)' }
                : { color: 'var(--fg-muted)', borderColor: 'transparent' }
              }
            >
              {label}
            </Link>
          )
        })}
        </div>

        <div className="ml-auto shrink-0 flex items-center gap-3">
          {showUpgrade && <UpgradePill onClick={() => setUpgradeOpen(true)} label={pillLabel} />}
          <ThemeToggle />
        </div>
      </nav>

      {upgradeOpen && <PaywallModal source={expiring ? 'nav_pro_countdown' : 'nav_upgrade'} onClose={() => setUpgradeOpen(false)} />}

      {/* ── Mobile bottom nav ── */}
      <nav
        className="sm:hidden fixed bottom-0 inset-x-0 z-40 flex items-center justify-around backdrop-blur-xl"
        style={{
          height: 'calc(52px + env(safe-area-inset-bottom))',
          paddingBottom: 'env(safe-area-inset-bottom)',
          background: 'var(--mobile-nav-bg)',
          borderTop: '1px solid var(--border)',
        }}
      >
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = href === '/study' ? isStudyActive(pathname) : pathname === href
          return (
            <Link
              key={href}
              href={href}
              className="flex flex-col items-center gap-[3px] py-1 px-3 transition-colors"
              style={{ color: active ? 'var(--accent)' : 'var(--fg-muted)' }}
            >
              <Icon active={active} />
              <span className="text-[10px] font-medium">{label}</span>
            </Link>
          )
        })}

        {/* More button */}
        <button
          onClick={() => setMoreOpen(true)}
          className="flex flex-col items-center gap-[3px] py-1 px-3 transition-colors"
          style={{ color: moreOpen ? 'var(--accent)' : 'var(--fg-muted)' }}
          aria-label="More options"
        >
          <MoreIcon active={moreOpen} />
          <span className="text-[10px] font-medium">More</span>
        </button>
      </nav>

      {/* ── More bottom sheet ── */}
      {moreOpen && (
        <>
          {/* Backdrop */}
          <div
            className="sm:hidden fixed inset-0 z-[45] bg-black/30"
            style={{ backdropFilter: 'blur(4px)', WebkitBackdropFilter: 'blur(4px)' }}
            onClick={() => setMoreOpen(false)}
          />
          {/* Sheet */}
          <div
            className="sm:hidden fixed bottom-0 inset-x-0 z-[46] rounded-t-[24px] overflow-hidden"
            style={{
              background: 'var(--mobile-nav-bg)',
              borderTop: '1px solid var(--border)',
              paddingBottom: 'calc(16px + env(safe-area-inset-bottom))',
              animation: 'sheet-up 260ms cubic-bezier(0.16, 1, 0.3, 1) both',
            }}
          >
            {/* Handle */}
            <div className="flex justify-center pt-3 pb-1">
              <div className="w-8 h-1 rounded-full" style={{ background: 'var(--border)' }} />
            </div>

            <div className="px-4 pt-3 pb-1">
              {[...(groupsOn ? [GROUPS_ITEM] : []), ...MORE_ITEMS].map(({ href, label, desc, icon: Icon }) => {
                const active = pathname === href
                return (
                  <Link
                    key={href}
                    href={href}
                    className="flex items-center gap-3.5 px-3 py-3.5 rounded-2xl transition-colors active:scale-[0.98]"
                    style={{ background: active ? 'var(--accent-soft)' : 'transparent' }}
                    onMouseEnter={e => !active && (e.currentTarget.style.background = 'var(--surface)')}
                    onMouseLeave={e => !active && (e.currentTarget.style.background = 'transparent')}
                  >
                    <div
                      className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                      style={{
                        background: active ? 'var(--accent-icon-bg)' : 'var(--surface-2)',
                        border: '1px solid var(--border)',
                        color: active ? 'var(--accent)' : 'var(--fg-muted)',
                      }}
                    >
                      <Icon />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[14px] font-semibold leading-snug" style={{ color: active ? 'var(--accent)' : 'var(--fg)' }}>{label}</p>
                      <p className="text-[12px] leading-snug mt-0.5" style={{ color: 'var(--fg-muted)' }}>{desc}</p>
                    </div>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--fg-faint)', flexShrink: 0 }}>
                      <polyline points="9 18 15 12 9 6" />
                    </svg>
                  </Link>
                )
              })}
            </div>
          </div>
        </>
      )}
    </>
  )
}

/* ── Upgrade pill: a persistent but quiet nudge for free users, everywhere
   the nav renders, rather than only at the few hard gates (Anki export,
   history cap, packs cap) and the one-time post-session nudge. Amber-on-
   amber-tint matches the same "Pro" visual language as the profile page's
   status card, so it reads as part of the same feature rather than a new
   ad slot. ── */
function UpgradePill({ onClick, compact, label }: { onClick: () => void; compact?: boolean; label: string }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-1 rounded-full font-medium transition-opacity hover:opacity-80 active:scale-[0.97] dark:bg-brand-500/[0.12] bg-brand-500/[0.14] border dark:border-brand-500/25 border-brand-600/25 text-brand-700 dark:text-brand-400 ${compact ? 'w-8 h-8 justify-center' : 'text-[12px] px-3 py-1.5'}`}
      aria-label={label === 'Upgrade' ? 'Upgrade to Pro' : label}
    >
      <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 1.5l2.6 6.6 7.1.5-5.5 4.5 1.9 6.9L12 15.9l-6.1 4.1 1.9-6.9-5.5-4.5 7.1-.5z" />
      </svg>
      {!compact && label}
    </button>
  )
}

/* ── Theme toggle ── */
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
      {isDark ? <SunIcon /> : <MoonIcon />}
    </button>
  )
}

/* ── Icons ── */
function HomeIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={active ? 2 : 1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <polyline points="9 22 9 12 15 12 15 22" />
    </svg>
  )
}
// A leaf: calm, and nothing like the other tabs at a glance.
function SpaceIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={active ? 2 : 1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
      <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
    </svg>
  )
}
function StudyIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={active ? 2 : 1.6} strokeLinecap="round" strokeLinejoin="round">
      <polygon points="12 2 2 7 12 12 22 7 12 2" />
      <polyline points="2 17 12 22 22 17" />
      <polyline points="2 12 12 17 22 12" />
    </svg>
  )
}
function GlossaryIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={active ? 2 : 1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    </svg>
  )
}
function HistoryIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={active ? 2 : 1.6} strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <polyline points="12 7 12 12 15 15" />
    </svg>
  )
}
function MoreIcon({ active }: { active: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={active ? 2 : 1.6} strokeLinecap="round" strokeLinejoin="round">
      <circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  )
}
function ImportMenuIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="8 17 12 21 16 17" />
      <line x1="12" y1="12" x2="12" y2="21" />
      <path d="M20.88 18.09A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.29" />
    </svg>
  )
}
function GroupsMenuIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="9" cy="8" r="3.2" /><path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" /><path d="M16 5.2a3.2 3.2 0 0 1 0 5.6M18 14.2c1.9.8 3 2.5 3 4.8" />
    </svg>
  )
}

function ProfileMenuIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  )
}
function StatsMenuIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="20" x2="18" y2="10" />
      <line x1="12" y1="20" x2="12" y2="4" />
      <line x1="6" y1="20" x2="6" y2="14" />
    </svg>
  )
}
function SunIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="5" />
      <line x1="12" y1="1" x2="12" y2="3" /><line x1="12" y1="21" x2="12" y2="23" />
      <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" /><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
      <line x1="1" y1="12" x2="3" y2="12" /><line x1="21" y1="12" x2="23" y2="12" />
      <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" /><line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
    </svg>
  )
}
function MoonIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  )
}
