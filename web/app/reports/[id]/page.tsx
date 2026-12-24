import type { Metadata } from 'next'
import { ReportDesk } from './report-desk'

// Opened from the email about a report. Useless without the key after the #.
export const metadata: Metadata = { title: 'Report', robots: { index: false, follow: false }, referrer: 'no-referrer' }

export default async function ReportPage(props: { params: Promise<{ id: string }> }) {
  return <ReportDesk id={(await props.params).id} />
}
