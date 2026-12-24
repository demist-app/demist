import { NOTES_PAGE_REVIEWED } from '@/lib/notesPage'
import type { MetadataRoute } from 'next'
import { LANGUAGE_ALTERNATES, LOCALES } from '@/lib/siteLanguage'
import { SUBJECT_PAGES } from '@/lib/subjectPages'
import { COMPARE_PAGES } from '@/lib/comparePages'
import { BEST_PAGES, BEST_PAGES_REVIEWED } from '@/lib/bestPages'
import { LECTURER_PAGE_REVIEWED } from '@/lib/lecturerPage'
import { NEED_PAGES, NEED_PAGES_REVIEWED } from '@/lib/needPages'

export default function sitemap(): MetadataRoute.Sitemap {
  const base = 'https://www.demist.app'
  const now = new Date()
  return [
    { url: `${base}/`, lastModified: now, changeFrequency: 'weekly', priority: 1, alternates: { languages: LANGUAGE_ALTERNATES } },
    ...LOCALES.map(l => ({
      url: `${base}/${l}`,
      lastModified: now,
      changeFrequency: 'monthly' as const,
      priority: 0.9,
      alternates: { languages: LANGUAGE_ALTERNATES },
    })),
    { url: `${base}/about`, lastModified: now, changeFrequency: 'monthly', priority: 0.9 },
    // One entry per subject page. Generated from the same list the routes
    // are, so adding a subject cannot leave the sitemap behind.
    ...SUBJECT_PAGES.map(p => ({
      url: `${base}/for/${p.slug}`,
      lastModified: now,
      changeFrequency: 'monthly' as const,
      priority: 0.8,
    })),
    ...NEED_PAGES.map(p => ({
      url: `${base}/for/${p.slug}`,
      lastModified: new Date(NEED_PAGES_REVIEWED),
      changeFrequency: 'monthly' as const,
      priority: 0.9,
    })),
    ...COMPARE_PAGES.map(p => ({
      url: `${base}/compare/${p.slug}`,
      lastModified: new Date(p.checkedOn),
      changeFrequency: 'monthly' as const,
      priority: 0.8,
    })),
    ...BEST_PAGES.map(p => ({
      url: `${base}/best/${p.slug}`,
      lastModified: new Date(p.reviewed ?? BEST_PAGES_REVIEWED),
      changeFrequency: 'monthly' as const,
      priority: 0.9,
    })),
    { url: `${base}/for-lecturers`, lastModified: new Date(LECTURER_PAGE_REVIEWED), changeFrequency: 'monthly', priority: 0.8 },
    { url: `${base}/course-rep`, lastModified: now, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${base}/lecture-notes`, lastModified: new Date(NOTES_PAGE_REVIEWED), changeFrequency: 'monthly', priority: 0.9 },
    { url: `${base}/lecture-recordings`, lastModified: now, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${base}/privacy`, lastModified: now, changeFrequency: 'yearly', priority: 0.3 },
    { url: `${base}/terms`, lastModified: now, changeFrequency: 'yearly', priority: 0.3 },
  ]
}
