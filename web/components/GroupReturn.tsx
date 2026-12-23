'use client'

// Someone who pressed Join before they had an account lands on the dashboard
// after signing up. This takes them back to the invite, once.
import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { forgetGroup, pendingGroup } from '@/lib/groups'

export function GroupReturn() {
  const pathname = usePathname()
  const router = useRouter()
  useEffect(() => {
    if (pathname !== '/dashboard') return
    const code = pendingGroup()
    if (!code) return
    forgetGroup()
    if (/^[A-Za-z0-9_-]{16,40}$/.test(code)) router.replace(`/g/${code}`)
  }, [pathname, router])
  return null
}
