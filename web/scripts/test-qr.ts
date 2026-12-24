// cd web && node_modules/.bin/jiti scripts/test-qr.ts
// Checks the QR code maker against the standard's published numbers, and square
// by square against another encoder (the copy that ships inside npm).
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { correction, formatBits, qrMatrix, qrPath, versionBits } from '../lib/qr'

// Worked example "HELLO WORLD", 1-M (thonky.com QR tutorial).
assert.deepEqual(correction([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17], 10), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23])
// Format strings for level M, masks 0 to 7, and version strings, from the standard's tables.
;['101010000010010', '101000100100101', '101111001111100', '101101101001011', '100010111111001', '100000011001110', '100111110010111', '100101010100000']
  .forEach((s, i) => assert.equal(formatBits(i).toString(2).padStart(15, '0'), s))
assert.deepEqual([7, 8, 9, 10].map(v => versionBits(v).toString(2).padStart(18, '0')), ['000111110010010100', '001000010110111100', '001001101010011001', '001010010011010011'])

const LINKS = ['https://demist.app/r/ab12cd34', 'https://www.demist.app/?utm_source=course_rep', 'A', ...[14, 15, 26, 27, 42, 62, 84, 106, 122, 152, 180, 181, 213].map(n => 'https://demist.app/'.padEnd(n, 'x7').slice(0, n))]
const vendor = [dirname(process.execPath), join(process.env.APPDATA ?? '', 'npm')].map(d => join(d, 'node_modules/npm/node_modules/qrcode-terminal/vendor/QRCode')).find(existsSync)
let compared = 0
if (vendor) {
  const req = createRequire(import.meta.url), QRCode = req(vendor), LEVEL = req(join(vendor, 'QRErrorCorrectLevel')).M
  for (const text of LINKS) for (let mask = 0; mask < 8; mask++) {
    const ours = qrMatrix(text, mask)
    const ref = new QRCode((ours.length - 17) / 4, LEVEL)
    ref.addData(text); ref.makeImpl(false, mask)
    assert.deepEqual(ours, ref.modules, `${text.length} characters, mask ${mask}`)
    compared++
  }
}
for (const text of LINKS) {
  const m = qrMatrix(text), { size, d } = qrPath(text)
  assert.equal(size, m.length + 8)
  // The picture holds exactly the same dark squares.
  const drawn = m.map(r => r.map(() => false))
  for (const [, x, y, w] of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) for (let i = 0; i < Number(w); i++) drawn[Number(y) - 4][Number(x) - 4 + i] = true
  assert.deepEqual(drawn, m)
}
assert.throws(() => qrMatrix('x'.repeat(214)))
console.log(`qr: passed. ${vendor ? `${compared} codes match the other encoder exactly` : 'NOT compared with another encoder: npm copy not found'}`)
