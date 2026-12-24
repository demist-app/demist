// npx tsx scripts/test-notes-file.ts <folder to write into>
// The Word file is opened by strangers' software: it must be a valid package
// whatever a student typed. Also needs python on the PATH, whose zipfile and
// XML parser are the independent check (node has no XML parser). If
// python-docx is there, it must open the file too.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { docx, fileName, longDate, madeLine, rightToLeft } from '../lib/notesFile'

const AWKWARD = 'R&D <b>"5 < 6"</b> \'x\' ]]> café naïve Łódź 工作记忆 🧠👩🏽‍🔬 \u0000\u0007\uFFFE\uD83D end'
const SHOWN = 'R&D <b>"5 < 6"</b> \'x\' ]]> café naïve Łódź 工作记忆 🧠👩🏽‍🔬  end'
const f = {
  title: 'Memory & "forgetting" <1>', heldAt: '2026-12-11T10:00:00Z', edited: true,
  sections: [
    { heading: 'Héading & more', points: [AWKWARD, '  leading and trailing  '] },
    { heading: '', points: ['A point with no heading'] },
    { heading: 'الذاكرة العاملة', points: ['الحلقة الصوتية تخزن الأصوات (1974).'] },
    { heading: 'A heading alone', points: [] },
  ],
  reminders: ['The essay is due on the twelfth of December.'],
  words: [{ term: 'Loop <x>', definition: 'Holds & "refreshes" sounds.' }],
}
async function main() {
const dir = process.argv[2] ?? '.'
const file = join(dir, 'notes-test.docx')
writeFileSync(file, await docx(f))
writeFileSync(join(dir, 'notes-test-empty.docx'), await docx({ title: '', heldAt: null, edited: false, sections: [], reminders: [], words: [] }))

const py = `
import sys, json, zipfile, xml.etree.ElementTree as E
out = {}
z = zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None
for n in z.namelist():
    if not n.endswith('/'): E.fromstring(z.read(n))
W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
r = E.fromstring(z.read('word/document.xml'))
out['names'] = [n for n in z.namelist() if not n.endswith('/')]
out['paras'] = [[(p.find(W+'pPr/'+W+'pStyle').get(W+'val') if p.find(W+'pPr/'+W+'pStyle') is not None else ''), p.find(W+'pPr/'+W+'bidi') is not None, ''.join(t.text or '' for t in p.iter(W+'t'))] for p in r.iter(W+'p')]
types = E.fromstring(z.read('[Content_Types].xml'))
out['missing'] = [o.get('PartName') for o in types if o.get('PartName') and o.get('PartName')[1:] not in z.namelist()]
try:
    import docx
    d = docx.Document(sys.argv[1])
    out['opened'] = [p.style.name for p in d.paragraphs]
    out['title'] = d.core_properties.title
except ImportError: out['opened'] = None
print(json.dumps(out))
`
const read = (p: string) => JSON.parse(execFileSync('python', ['-I', '-c', py, p], { encoding: 'utf8' }))
const got = read(file)
assert.deepEqual(got.missing, [])
const paras = got.paras as [string, boolean, string][]
assert.deepEqual(paras.map(p => p[2]), [
  f.title, longDate(f.heldAt), 'Héading & more', SHOWN, '  leading and trailing  ', 'A point with no heading',
  'الذاكرة العاملة', 'الحلقة الصوتية تخزن الأصوات (1974).', 'A heading alone',
  'Dates and reminders, in the lecturer’s words', f.reminders[0], 'Words explained', 'Loop <x>: Holds & "refreshes" sounds.', madeLine(true),
])
assert.deepEqual(paras.map(p => p[1]).map((x, i) => x ? i : -1).filter(i => i >= 0), [6, 7], 'only the Arabic runs right to left')
assert.equal(paras[2][0], 'Heading1'); assert.equal(paras[3][0], 'ListBullet')
if (got.opened) { assert.equal(got.opened.length, paras.length); assert.equal(got.title, f.title); console.log('python-docx opens it:', [...new Set(got.opened)].join(', ')) }
else console.log('python-docx not installed: skipped')
assert.equal(read(join(dir, 'notes-test-empty.docx')).paras.length, 2)

assert(!rightToLeft('1974 model') && rightToLeft('(1974) نموذج') && !rightToLeft('🧠') && rightToLeft('שלום'))

// Names Windows will take.
const at = '2026-12-11T10:00:00Z'
const names: [string, string][] = [
  ['Memory: part 1/2 "why?"', 'Memory part 1 2 why, 11 Dec 2026.docx'],
  ['CON', 'Lecture CON, 11 Dec 2026.docx'], ['nul.txt', 'Lecture nul.txt, 11 Dec 2026.docx'], ['Contract law', 'Contract law, 11 Dec 2026.docx'],
  ['...', 'Lecture notes, 11 Dec 2026.docx'], ['', 'Lecture notes, 11 Dec 2026.docx'], [' ../../etc/passwd ', 'etc passwd, 11 Dec 2026.docx'],
  ['Notes\u202Etxt.exe', 'Notestxt.exe, 11 Dec 2026.docx'], ['Mémoire 工作 🧠', 'Mémoire 工作 🧠, 11 Dec 2026.docx'], ['a\nb\tc', 'a b c, 11 Dec 2026.docx'],
]
for (const [t, want] of names) assert.equal(fileName(t, at, 'docx'), want)
assert.equal(fileName('End.', null, 'docx'), 'End.docx')
const long = fileName('🧠'.repeat(300), at, 'docx')
assert(long.length < 200 && !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(long), 'a long name is cut between characters')
console.log('notes file: all good')
}
main().catch(e => { console.error(e); process.exit(1) })
