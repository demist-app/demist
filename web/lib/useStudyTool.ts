'use client'

import { useEffect, useState } from 'react'
import { isElectronNative } from '@/lib/electronNative'
import { useFeature } from '@/lib/useFeature'
import type { Feature } from '@/lib/features'

/**
 * Whether to show a study tool that uses our server's model. In the Windows
 * app they have their own switch, because there lecture text leaves the
 * computer only for these, and only after asking (lib/serverAgreement.ts).
 * All but the exam sheet also need the lecture page switched on, as the server does.
 */
export function useStudyTool(f: Feature): boolean {
  const on = useFeature(f), page = useFeature('lecture_page'), desktop = useFeature('desktop_study_tools')
  // Unknown until the page is running, so nothing flashes up.
  const [native, setNative] = useState<boolean | null>(null)
  useEffect(() => setNative(isElectronNative()), [])
  return native !== null && (!native || desktop) && on && (page || f === 'exam_sheet')
}
