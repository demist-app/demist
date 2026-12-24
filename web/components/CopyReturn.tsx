'use client'

// After signing up from shared notes, the dashboard is where people land. This
// takes them back to the notes, once, where the copy finishes saving itself.
// Goes BEFORE GroupReturn in the layout: a waiting group invite is dealt with
// first, and the copy on the next visit to Home.
import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { pendingGroup } from '@/lib/groups'
import { takePendingCopy } from '@/lib/savedCopy'

export function CopyReturn() {
  const pathname = usePathname()
  const router = useRouter()
  useEffect(() => {
    if (pathname !== '/dashboard' || pendingGroup()) return
    const id = takePendingCopy()
    if (id) router.replace(`/n/${id}`)
  }, [pathname, router])
  return null
}
