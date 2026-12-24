'use client'

import { useEffect, useState } from 'react'
import { isElectronNative } from '@/lib/electronNative'
import { useFeature } from '@/lib/useFeature'
import type { Feature } from '@/lib/features'

/**
 * Whether to show a study tool that uses our server's model. Never in the
 * Windows app: lecture text stays on that computer. All but the exam sheet
 * also need the lecture page switched on, as the server does.
 */
export function useStudyTool(f: Feature): boolean {
  const on = useFeature(f), page = useFeature('lecture_page')
  const [web, setWeb] = useState(false)
  useEffect(() => setWeb(!isElectronNative()), [])
  return web && on && (page || f === 'exam_sheet')
}
