'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { FEATURES, featureAllowed, type Feature, type FeatureState } from '@/lib/features'

// One read per page load, shared by every caller.
let internal: Promise<boolean> | null = null
function isInternal(): Promise<boolean> {
  internal ??= (async () => {
    const sb = createClient()
    const { data: { session } } = await sb.auth.getSession()
    if (!session) { internal = null; return false }
    const { data, error } = await sb.from('profiles').select('is_internal').eq('id', session.user.id).maybeSingle()
    if (error) { internal = null; return false }
    return data?.is_internal === true
  })()
  return internal
}

/** False until known, so a hidden feature never flashes up. */
export function useFeature(f: Feature): boolean {
  const state = FEATURES[f] as FeatureState
  const [on, setOn] = useState(state === 'on')
  useEffect(() => {
    if (state !== 'internal') return
    let gone = false
    isInternal().then(yes => { if (!gone) setOn(featureAllowed(f, yes)) })
    return () => { gone = true }
  }, [f, state])
  return on
}
