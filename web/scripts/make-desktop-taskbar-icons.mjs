// Taskbar, Start menu and badge icons for the Windows app (desktop/build/appx),
// drawn from the same waveform as web/app/icon.svg.
//
// WHY (2026-11-29). The October rebrand replaced the tiles but missed
// Square44x44Logo.targetsize-24_altform-unplated.png and BadgeLogo.png, so the
// taskbar kept the old amber waveform. Windows picks the "unplated" icon
// (no tile behind it) for the taskbar: altform-unplated is used on dark
// taskbars, so it gets lighter tints that stay visible there, and
// altform-lightunplated uses the brand colours for light taskbars. The badge
// must be a white silhouette.
//
//   cd web && node scripts/make-desktop-taskbar-icons.mjs
import sharp from 'sharp'
import path from 'node:path'

const OUT = path.join(process.cwd(), '..', 'desktop', 'build', 'appx')
const SIZES = [16, 24, 32, 48, 256]

// Bars as in icon.svg (32 grid), but filling the square: no tile, small padding.
const BARS = [
  { x: 7, y1: 14, y2: 18, w: 2.5, c: 0 },
  { x: 11, y1: 11, y2: 21, w: 2.5, c: 1 },
  { x: 16, y1: 8, y2: 24, w: 3, c: 2 },
  { x: 21, y1: 11, y2: 21, w: 2.5, c: 1 },
  { x: 25, y1: 14, y2: 18, w: 2.5, c: 0 },
]
const BRAND = ['#5B3F8F', '#556EAE', '#2A777A']
const ON_DARK = ['#C3B2EA', '#9DB0E6', '#6CC3C6']

function svg(colours, scaleUp = 1.25) {
  // Scale the 32-unit glyph (x 7..25, y 8..24) up around the centre so it fills the icon.
  const lines = BARS.map(b => `<line x1="${b.x}" y1="${b.y1}" x2="${b.x}" y2="${b.y2}" stroke="${colours[b.c]}" stroke-width="${b.w}" stroke-linecap="round"/>`).join('')
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><g transform="translate(16 16) scale(${scaleUp}) translate(-16 -16)">${lines}</g></svg>`)
}

async function write(name, buf, size) {
  await sharp(buf, { density: 72 * Math.max(1, size / 32) * 4 }).resize(size, size).png().toFile(path.join(OUT, name))
  console.log('wrote', name)
}

for (const size of SIZES) {
  await write(`Square44x44Logo.targetsize-${size}_altform-unplated.png`, svg(ON_DARK), size)
  await write(`Square44x44Logo.targetsize-${size}_altform-lightunplated.png`, svg(BRAND), size)
}
await write('BadgeLogo.png', svg(['#FFFFFF', '#FFFFFF', '#FFFFFF'], 1.15), 24)
