// cd web && node_modules/.bin/jiti scripts/test-captions.ts
// Every kind of caption file students can download, written by hand in the
// shape each site produces, plus the ways they arrive broken.
import assert from 'node:assert/strict'
import { captionFile, captionsToText, captionDocx, docxLines } from '../lib/captions'

let n = 0
const enc = (s: string) => new TextEncoder().encode(s)
const text = (s: string) => { const r = captionsToText(s); assert(r.ok, JSON.stringify(r)); return r.text }
const is = (got: unknown, want: unknown, what: string) => { n++; assert.deepEqual(got, want, what) }
const lacks = (t: string, ...bad: string[]) => { for (const b of bad) { n++; assert(!t.includes(b), `"${b}" left in: ${t.slice(0, 300)}`) } }

// Panopto SRT: numbers, commas, sentences cut anywhere.
is(text('1\r\n00:00:00,000 --> 00:00:04,120\r\nOkay so today we are looking at the\r\n\r\n2\r\n00:00:04,120 --> 00:00:08,000\r\ncardiac cycle, and why pressure\r\nchanges before volume does.\r\n\r\n3\r\n00:00:08,000 --> 00:00:09,000\r\n2024 was the last review.\r\n'),
  'Okay so today we are looking at the cardiac cycle, and why pressure changes before volume does. 2024 was the last review.', 'panopto srt')
// A caption that IS a number, and no blank lines between captions.
is(text('1\n00:00:01,000 --> 00:00:02,000\nThe answer is\n2\n00:00:02,000 --> 00:00:03,000\n42\n3\n00:00:03,000 --> 00:00:04,000\nas we saw.'), 'The answer is 42 as we saw.', 'numbers as speech')

// Zoom VTT: every caption starts with a name, lecturer and students.
const zoom = text('WEBVTT\n\n1\n00:00:03.270 --> 00:00:07.890\nDr Helen Ward: Right, so remember: glycolysis happens in the cytoplasm.\n\n2\n00:00:08.000 --> 00:00:10.000\nPriya Patel: Can I ask about ATP?\n\n3\n00:00:10.500 --> 00:00:12.000\njsmith23: Same question.\n\n4\n00:00:12.500 --> 00:00:15.000\nDr Helen Ward: Yes. Ratio is 2:1 here, at 10:30 we stop.')
is(zoom, 'Right, so remember: glycolysis happens in the cytoplasm. Can I ask about ATP? Same question. Yes. Ratio is 2:1 here, at 10:30 we stop.', 'zoom vtt')

// Teams VTT: voice tags over two lines, long ids, a NOTE block, settings.
const teams = text('WEBVTT\n\nNOTE duration:"00:50:01.0000000"\n\nNOTE recognizability:0.9\n\n1f2e3d4c-1111-2222-3333-444455556666/12-0\n00:00:05.123 --> 00:00:08.456 line:90% align:middle\n<v Okafor, Daniel (Student)>So the tort of negligence\nneeds a duty of care.</v>\n\nNOTE Confidence: 0.91\n\n1f2e3d4c-1111-2222-3333-444455556666/13-0\n00:00:08.500 --> 00:00:10.000\n<v.loud Jane Smith>And a breach &amp; damage.</v>')
is(teams, 'So the tort of negligence needs a duty of care. And a breach & damage.', 'teams vtt')

// YouTube rolling captions with word timings.
is(text(`WEBVTT\nKind: captions\nLanguage: en\n
00:00:00.160 --> 00:00:02.230 align:start position:0%
 
hello<00:00:00.480><c> and</c><00:00:00.640><c> welcome</c>

00:00:02.230 --> 00:00:02.240 align:start position:0%
hello and welcome
 

00:00:02.240 --> 00:00:04.470 align:start position:0%
hello and welcome
to<00:00:02.480><c> the</c><00:00:02.720><c> lecture</c>

00:00:04.470 --> 00:00:04.480 align:start position:0%
to the lecture
 

00:00:04.480 --> 00:00:07.000 align:start position:0%
to the lecture
on<00:00:05.000><c> very</c><00:00:05.200><c> very</c><00:00:05.400><c> small</c><00:00:05.600><c> things</c>`), 'hello and welcome to the lecture on very very small things', 'youtube')
// Live captions that grow a word at a time.
is(text(['enzymes lower', 'enzymes lower the activation', 'enzymes lower the activation energy', 'activation energy of a reaction'].map((t, i) => `${i + 1}\n00:00:0${i},000 --> 00:00:0${i + 1},000\n${t}`).join('\n\n')), 'enzymes lower the activation energy of a reaction', 'growing')
// Someone genuinely repeating themselves in an ordinary file keeps both.
is(text('1\n00:00:01,000 --> 00:00:02,000\nThis is very\n\n2\n00:00:02,000 --> 00:00:03,000\nvery important.\n\n3\n00:00:03,000 --> 00:00:04,000\nDo not lose heat.\n\n4\n00:00:04,000 --> 00:00:05,000\nDo not lose heat.'), 'This is very very important. Do not lose heat. Do not lose heat.', 'genuine repeat')
// The same caption written twice with the same time is a fault in the file.
is(text('1\n00:00:01,000 --> 00:00:02,000\nOne thing only.\n\n2\n00:00:01,000 --> 00:00:02,000\nOne thing only.'), 'One thing only.', 'doubled')

// Tags, positions, sounds; maths with < and > survives.
is(text('1\n00:00:01,000 --> 00:00:02,000\n{\\an8}<i>Where p &lt; 0.05</i> and n > 30, <font color="#fff">reject</font>\n\n2\n00:00:02,000 --> 00:00:03,000\n[Music] ♪ (applause)\n\n3\n00:00:03,000 --> 00:00:04,000\n>> the null, if p < 0.05 [and] it&#39;s caf&eacute;&nbsp;data'), "Where p < 0.05 and n > 30, reject the null, if p < 0.05 [and] it's café data", 'tags')
// A colon in speech is not a speaker.
is(text('1\n00:00:01,000 --> 00:00:02,000\nWorking Memory: a system for holding things.\n\n2\n00:00:02,000 --> 00:00:03,000\nIt has parts.\n\n3\n00:00:03,000 --> 00:00:04,000\nNote: this is examined.\n\n4\n00:00:05,000 --> 00:00:06,000\nIt really is.'), 'Working Memory: a system for holding things. It has parts. Note: this is examined. It really is.', 'colon')

// Teams Word file, new layout (name and time in one run, words after a break).
const p = (...runs: string[]) => `<w:p><w:pPr><w:pStyle w:val="x"/></w:pPr>${runs.map(r => r === 'BR' ? '<w:r><w:br/></w:r>' : `<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${r}</w:t></w:r>`).join('')}</w:p>`
const docx = `<w:document><w:body>${p('Property Law Week 4-20261112_090312-Meeting Recording')}${p('November 12, 2026, 9:03AM')}${p('50m 11s')}${p('Helen Ward', ' started transcription')}${p('Helen Ward', '   0:05', 'BR', 'A lease needs exclusive', ' possession &amp; a term.')}${p('Chukwu, Ada (Student)', '   1:12', 'BR', 'Is a lodger different?')}${p('Helen Ward   1:15', 'BR', 'Yes. Street v Mountford is due at 10:30.')}${p('Helen Ward stopped transcription')}</w:body></w:document>`
const d = captionDocx(docx); assert(d.ok && d.timed)
lacks(d.text, 'Helen', 'Chukwu', 'Ada', 'started', '0:05', '50m')
is(d.text.endsWith('A lease needs exclusive possession & a term. Is a lodger different? Yes. Street v Mountford is due at 10:30.'), true, d.text)
// Older Teams Word layout: time range, name, words.
const old = captionDocx([['0:0:0.0 --&gt; 0:0:3.120'], ['Helen Ward'], ['Osmosis moves water.'], ['0:0:3.120 --&gt; 0:0:6.0'], ['Ada Chukwu'], ['Down which gradient?'], ['0:0:6.0 --&gt; 0:0:9.0'], ['Helen Ward'], ['Water potential.']].map(r => p(...r)).join(''))
assert(old.ok); is(old.text, 'Osmosis moves water. Down which gradient? Water potential.', 'old teams docx')
is(docxLines('<w:p><w:r><w:t>a</w:t><w:tab/><w:t>b</w:t></w:r></w:p><w:p/>'), ['a\tb'], 'docx lines')
// An ordinary Word document is not mistaken for a transcript.
const essay = captionDocx(p('Seminar plan') + p('We meet at 10:30 and finish at 11:20.') + p('Working Memory: read chapter 4.') + p('Bring notes.'))
assert(essay.ok && !essay.timed); is(essay.text, 'Seminar plan\nWe meet at 10:30 and finish at 11:20.\nWorking Memory: read chapter 4.\nBring notes.', 'essay')

// Plain text from Echo360, Panopto, Otter and YouTube's panel.
is(text('[00:00:05] Lecturer: Demand slopes down.\n[00:00:09] Student 2: Always?\n[00:00:12] Lecturer: Nearly always.'), 'Demand slopes down. Always? Nearly always.', 'echo txt')
is(text('Jane Smith  0:05\nDemand slopes down\nwhen price rises.\n\nTom de Vries  0:45\nWhat about Giffen goods?\n\nJane Smith  1:02\nGood point.'), 'Demand slopes down when price rises. What about Giffen goods? Good point.', 'otter txt')
is(text('0:00\nhello everyone\n0:04\ntoday is about\n1:02:09\nsupply and demand'), 'hello everyone today is about supply and demand', 'youtube panel')
is(text('00:00:01 Jane Smith\nSupply slopes up.\n00:00:05 Omar Khan\nWhy is that?\n00:00:09 Jane Smith\nCosts rise.'), 'Supply slopes up. Why is that? Costs rise.', 'time then name')
is(text('Speaker 1: The kidney filters blood.\nSpeaker 2: How much?\nSpeaker 1: About 180 litres a day.'), 'The kidney filters blood.\nHow much?\nAbout 180 litres a day.', 'untimed speakers')
const own = 'Revision notes\n\nDefinition: osmosis is water moving.\nExample: a cell at 10:30.\nDefinition: diffusion is anything moving.\n\nDone.'
is(text(own), own, 'own notes untouched')

// Encodings.
const srt = '1\n00:00:01,000 --> 00:00:02,000\nCafé naïve, it’s “here” £5'
const want = 'Café naïve, it’s “here” £5'
const u16 = (s: string, le: boolean, bom: boolean) => { const b = new Uint8Array(s.length * 2 + (bom ? 2 : 0)); const v = new DataView(b.buffer); let o = 0; if (bom) { v.setUint16(0, 0xfeff, le); o = 2 } for (let i = 0; i < s.length; i++) v.setUint16(o + i * 2, s.charCodeAt(i), le); return b }
const cp: Record<string, number> = { '’': 0x92, '“': 0x93, '”': 0x94 }
for (const [what, b] of [['utf8', enc(srt)], ['utf8 bom', enc(`\ufeff${srt}`)], ['utf16le bom', u16(srt, true, true)], ['utf16be bom', u16(srt, false, true)], ['utf16le bare', u16(srt, true, false)], ['utf16be bare', u16(srt, false, false)], ['1252', Uint8Array.from([...srt].map(c => cp[c] ?? c.charCodeAt(0)))]] as const) {
  const r = captionFile(b); is(r.ok && r.text, want, what)
}
is(text('WEBVTT\r\r00:01.000 --> 00:02.000\rOld Mac line ends here.'), 'Old Mac line ends here.', 'CR only, no hours')
is(text('1\n00:00:01,000 --> 00:00:02,000\n细胞膜控制\n\n2\n00:00:02,000 --> 00:00:03,000\n物质进出。'), '细胞膜控制物质进出。', 'chinese joins without a space')

// Things that are not captions.
const bad = (r: ReturnType<typeof captionFile>, want: string) => is(r.ok ? r.text : r.problem, want, want)
bad(captionFile(new Uint8Array()), 'empty'); bad(captionFile(enc(' \n ')), 'empty')
bad(captionFile(Uint8Array.from({ length: 5000 }, (_, i) => (i * 7919) % 256)), 'not_text')
bad(captionFile(enc('%PDF-1.7\n1 0 obj')), 'not_text')
bad(captionFile(enc('<!DOCTYPE html><html><title>Sign in</title></html>')), 'web_page')
bad(captionFile(enc('10:02:11 From Priya Patel to Everyone:\n\tcan you hear me\n10:02:20 From Tom to Everyone:\n\tyes')), 'chat')
bad(captionFile(enc('WEBVTT\n\n')), 'no_words')
bad(captionFile(enc('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n[Music]')), 'no_words')
bad(captionFile(enc('WEBVTT\n\n00:00:00.000 --> 00:00:05.000\nthumbs-1.jpg#xywh=0,0,160,90')), 'no_words')

// Three hours, plain and rolling: nothing lost, and quick.
const cues = 5400, stamp = (s: number) => `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.000`
const line = (i: number) => `line${i} says point ${i} about cells`
const t0 = Date.now()
const long = captionsToText('WEBVTT\n\n' + Array.from({ length: cues }, (_, i) => `${i + 1}\n${stamp(i * 2)} --> ${stamp(i * 2 + 2)}\nHelen Ward: ${line(i)}`).join('\n\n'))
const roll = captionsToText('WEBVTT\n\n' + Array.from({ length: cues }, (_, i) => `${stamp(i * 2)} --> ${stamp(i * 2 + 2)}\n${i ? `${line(i - 1)}\n` : ''}${line(i)}`).join('\n\n'))
const full = Array.from({ length: cues }, (_, i) => line(i)).join(' ')
assert(long.ok && roll.ok); is(long.text === full, true, 'three hours'); is(roll.text === full, true, 'three hours rolling'); is(long.minutes, 180, 'length')
const ms = Date.now() - t0; assert(ms < 3000, `slow: ${ms}ms`)
console.log(`captions: ${n} checks passed, two 3-hour files in ${ms}ms`)
