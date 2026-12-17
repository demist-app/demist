import { icsText } from '@/lib/lectureReminder'

// A lecture reminder as an .ics file (lib/lectureReminder.ts). A plain https
// address rather than a download made in the page, because the Windows app
// opens https links in the student's browser, which hands the file to their
// calendar. Nothing personal is in the request or the file.
export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams
  const start = q.get('start') ?? ''
  const body = /^\d{8}T\d{6}$/.test(start) ? icsText(start, q.get('weekly') === '1') : null
  if (!body) return new Response('Bad reminder time', { status: 400 })
  return new Response(body, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'attachment; filename="demist-lecture.ics"',
      'Cache-Control': 'no-store',
    },
  })
}
