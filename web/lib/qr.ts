// A QR code for a link, made here so a poster needs no outside service (which
// would see every rep's invite code). Text as bytes, medium error correction,
// versions 1 to 10: up to 213 characters, far more than any Demist link.
// Follows ISO/IEC 18004; checked module by module against another encoder in
// scripts/test-qr.ts.

// Per version, medium level: error-correction words per block, then blocks of
// [how many, data words each].
const BLOCKS: [number, [number, number][]][] = [
  [10, [[1, 16]]], [16, [[1, 28]]], [26, [[1, 44]]], [18, [[2, 32]]], [24, [[2, 43]]],
  [16, [[4, 27]]], [18, [[4, 31]]], [22, [[2, 38], [2, 39]]], [22, [[3, 36], [2, 37]]], [26, [[4, 43], [1, 44]]],
]
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]]

const EXP: number[] = [], LOG: number[] = []
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d }
const mul = (a: number, b: number) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0)

export function correction(data: number[], n: number): number[] {
  let gen = [1]
  for (let i = 0; i < n; i++) {
    const next = new Array(gen.length + 1).fill(0)
    gen.forEach((g, j) => { next[j] ^= g; next[j + 1] ^= mul(g, EXP[i]) })
    gen = next
  }
  const rem = [...data, ...new Array(n).fill(0)]
  for (let i = 0; i < data.length; i++) { const f = rem[i]; if (f) gen.forEach((g, j) => { rem[i + j] ^= mul(g, f) }) }
  return rem.slice(data.length)
}

function codewords(bytes: Uint8Array, v: number): number[] {
  const [ec, groups] = BLOCKS[v - 1]
  const room = groups.reduce((s, [n, d]) => s + n * d, 0)
  const bits: number[] = []
  const put = (val: number, len: number) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1) }
  put(4, 4); put(bytes.length, v < 10 ? 8 : 16); bytes.forEach(b => put(b, 8))
  put(0, Math.min(4, room * 8 - bits.length))
  while (bits.length % 8) bits.push(0)
  const data: number[] = []
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2))
  for (let p = 0; data.length < room; p++) data.push(p % 2 ? 17 : 236)
  const blocks: number[][] = []
  let at = 0
  for (const [n, d] of groups) for (let i = 0; i < n; i++) { blocks.push(data.slice(at, at + d)); at += d }
  const out: number[] = []
  const deal = (bs: number[][]) => { for (let i = 0; i < Math.max(...bs.map(b => b.length)); i++) for (const b of bs) if (i < b.length) out.push(b[i]) }
  deal(blocks); deal(blocks.map(b => correction(b, ec)))
  return out
}

const MASKS: ((r: number, c: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0, r => r % 2 === 0, (_, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
]
// The bits that say which level and mask were used, and the version for 7 and up.
export const formatBits = (mask: number) => { let d = mask << 10; for (let i = 14; i >= 10; i--) if (d & (1 << i)) d ^= 0x537 << (i - 10); return ((mask << 10) | d) ^ 0x5412 }
export const versionBits = (v: number) => { let d = v << 12; for (let i = 17; i >= 12; i--) if (d & (1 << i)) d ^= 0x1f25 << (i - 12); return (v << 12) | d }

function draw(v: number, words: number[], mask: number): boolean[][] {
  const size = 17 + v * 4
  const m: (boolean | null)[][] = Array.from({ length: size }, () => new Array(size).fill(null))
  const finder = (r0: number, c0: number) => {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
      if (r0 + r < 0 || c0 + c < 0 || r0 + r >= size || c0 + c >= size) continue
      const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3))
      m[r0 + r][c0 + c] = ring !== 2 && ring <= 3
    }
  }
  finder(0, 0); finder(0, size - 7); finder(size - 7, 0)
  const al = ALIGN[v - 1], last = al.length - 1
  al.forEach((r, i) => al.forEach((c, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return   // the big corner squares
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) m[r + y][c + x] = Math.max(Math.abs(y), Math.abs(x)) !== 1
  }))
  for (let i = 8; i < size - 8; i++) { m[6][i] = i % 2 === 0; m[i][6] = i % 2 === 0 }
  const f = formatBits(mask)
  for (let i = 0; i < 15; i++) {
    const on = ((f >> i) & 1) === 1
    m[i < 6 ? i : i < 8 ? i + 1 : size - 15 + i][8] = on
    m[8][i < 8 ? size - 1 - i : i < 9 ? 7 : 14 - i] = on
  }
  m[size - 8][8] = true
  if (v >= 7) {
    const b = versionBits(v)
    for (let i = 0; i < 18; i++) { const on = ((b >> i) & 1) === 1, a = Math.floor(i / 3), z = size - 11 + (i % 3); m[a][z] = on; m[z][a] = on }
  }
  let bit = 0
  let rising = true
  for (let right = size - 1; right > 0; right -= 2, rising = !rising) {
    if (right === 6) right--   // the timing line has a column to itself
    for (let k = 0; k < size; k++) for (const c of [right, right - 1]) {
      const r = rising ? size - 1 - k : k
      if (m[r][c] !== null) continue
      const on = bit < words.length * 8 && ((words[bit >> 3] >> (7 - (bit & 7))) & 1) === 1
      m[r][c] = on !== MASKS[mask](r, c)
      bit++
    }
  }
  return m as boolean[][]
}

// How hard a pattern is to scan. The lowest of the eight masks is used.
function penalty(m: boolean[][]): number {
  const n = m.length
  let p = 0, dark = 0
  const line = (get: (i: number) => boolean) => {
    let run = 1
    for (let i = 1; i <= n; i++) {
      if (i < n && get(i) === get(i - 1)) { run++; continue }
      if (run >= 5) p += run - 2
      run = 1
    }
    for (let i = 0; i + 10 < n; i++) {
      const s = Array.from({ length: 11 }, (_, k) => (get(i + k) ? 1 : 0)).join('')
      if (s === '10111010000' || s === '00001011101') p += 40
    }
  }
  for (let i = 0; i < n; i++) { line(k => m[i][k]); line(k => m[k][i]) }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (m[r][c]) dark++
    if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) p += 3
  }
  return p + Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10
}

/** Rows of dark (true) and light squares, without the quiet border. */
export function qrMatrix(text: string, mask?: number): boolean[][] {
  const bytes = new TextEncoder().encode(text)
  const v = BLOCKS.findIndex(([, g], i) => bytes.length <= g.reduce((s, [n, d]) => s + n * d, 0) - (i < 9 ? 2 : 3)) + 1
  if (!v) throw new Error('too long for a QR code')
  const words = codewords(bytes, v)
  if (mask !== undefined) return draw(v, words, mask)
  return MASKS.map((_, k) => draw(v, words, k)).reduce((a, b) => (penalty(b) < penalty(a) ? b : a))
}

/** One SVG path for the dark squares, drawn inside a border of 4 light ones. */
export function qrPath(text: string): { size: number; d: string } {
  const m = qrMatrix(text)
  let d = ''
  m.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue
      let w = 1
      while (row[x + w]) w++
      d += `M${x + 4} ${y + 4}h${w}v1h-${w}z`
      x += w
    }
  })
  return { size: m.length + 8, d }
}
