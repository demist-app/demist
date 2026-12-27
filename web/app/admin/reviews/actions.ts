'use server'

import { revalidatePath } from 'next/cache'
import { adminOnly } from '@/lib/siteAdmin'

export type Result = { ok: boolean; message: string; at: number }
const say = (ok: boolean, message: string): Result => ({ ok, message, at: Date.now() })
const text = (f: FormData, k: string) => String(f.get(k) ?? '').replace(/\r\n/g, '\n').trim()

// A server action is a public endpoint, so each one checks who is asking.
export async function saveReview(_: Result | null, form: FormData): Promise<Result> {
  try {
    const admin = await adminOnly()
    if (!admin) return say(false, 'You are signed out. Sign in again in another tab, then press Save.')
    const id = text(form, 'id')
    const row = { quote: text(form, 'quote').replace(/^["“]|["”]$/g, '').trim(), name: text(form, 'name'), detail: text(form, 'detail') || null, shown: form.get('shown') === 'on' }
    if (!row.quote || !row.name) return say(false, 'It needs the review and a name.')
    if (row.quote.length > 1000 || row.name.length > 80 || (row.detail?.length ?? 0) > 120) return say(false, 'Too long: 1000 characters for the review, 80 for the name, 120 for the detail.')
    const { data, error } = id
      ? await admin.from('testimonials').update(row).eq('id', id).select('id')
      : await admin.from('testimonials').insert(row).select('id')
    if (error || !data?.length) {
      console.error('reviews: save', error?.code, error?.message)
      return say(false, 'It did not save. Try again.')
    }
    revalidatePath('/', 'layout')   // home, its translations and every /for page
    return say(true, row.shown ? 'Saved. It is on the website.' : 'Saved, not on the website.')
  } catch (e) {
    console.error('reviews: save', (e as Error).message)
    return say(false, 'It did not save. Try again.')
  }
}

/** Puts a review someone sent in on the website, exactly as they wrote it. */
export async function approveReview(id: string): Promise<Result> {
  try {
    const admin = await adminOnly()
    if (!admin) return say(false, 'You are signed out.')
    const { data, error } = await admin.from('testimonials').update({ pending: false, shown: true }).eq('id', id).eq('pending', true).select('id')
    if (error || !data?.length) {
      console.error('reviews: approve', error?.code, error?.message)
      return say(false, 'It was not approved. Reload the page and try again.')
    }
    revalidatePath('/', 'layout')
    return say(true, 'Approved. It is on the website.')
  } catch (e) {
    console.error('reviews: approve', (e as Error).message)
    return say(false, 'It was not approved. Try again.')
  }
}

export async function deleteReview(id: string): Promise<Result> {
  try {
    const admin = await adminOnly()
    if (!admin) return say(false, 'You are signed out.')
    const { data, error } = await admin.from('testimonials').delete().eq('id', id).select('id')
    if (error || !data?.length) {
      console.error('reviews: delete', error?.code, error?.message)
      return say(false, 'It was not deleted. Try again.')
    }
    revalidatePath('/', 'layout')
    return say(true, 'Deleted.')
  } catch (e) {
    console.error('reviews: delete', (e as Error).message)
    return say(false, 'It was not deleted. Try again.')
  }
}
