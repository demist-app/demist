// GENERATED from web/lib/readAll.ts by scripts/sync-shared.mjs. Do not edit here.
// Supabase returns at most 1000 rows for one select and says nothing about
// the rest. page() must have a fixed order. Null: something could not be read.
export async function readAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>, size = 1000): Promise<T[] | null> {
  const out: T[] = []
  for (;;) {
    const { data, error } = await page(out.length, out.length + size - 1)
    if (error) return null
    const rows = (data ?? []) as T[]
    out.push(...rows)
    if (rows.length < size) return out
  }
}
