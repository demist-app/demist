// GENERATED from web/lib/notesFile.ts by scripts/sync-shared.mjs. Do not edit here.
// A lecture's notes as something to keep: a Word document, or a page to print
// or save as PDF. Pure (JSZip works in node too), tested by
// scripts/test-notes-file.ts. The browser half is lib/saveNotes.ts.
import type { NotesSection } from './lectureNotes'

export interface NotesFile {
  title: string
  heldAt: string | null
  sections: NotesSection[]
  reminders: string[]
  words: { term: string; definition: string }[]
  edited: boolean          // the student changed the notes
}

export const longDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
export const REMINDERS_HEADING = 'Dates and reminders, in the lecturer’s words'
export const WORDS_HEADING = 'Words explained'
export const madeLine = (edited: boolean) =>
  `Made automatically from the transcript by Demist${edited ? ', then changed by the student' : ''}. It may contain mistakes. Check anything important against your lecture.`

// Windows refuses these characters and names, and drops a dot or space at the
// end. Direction marks go too: they can make a name read as something else.
export function fileName(title: string, heldAt: string | null, ext: string): string {
  const day = heldAt ? new Date(heldAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''
  let t = xmlSafe(title).replace(/[<>:"/\\|?*]+/g, ' ').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ')
  t = [...t].slice(0, 80).join('').replace(/^[. ]+|[. ]+$/g, '')
  if (/^(con|prn|aux|nul|com\d|lpt\d)\s*(\.|$)/i.test(t)) t = `Lecture ${t}`
  return `${t || 'Lecture notes'}${day ? `, ${day}` : ''}.${ext}`
}

// What XML 1.0 cannot hold at all, even escaped: Word calls a file with one
// of these corrupt and will not open it.
const xmlSafe = (s: string) => s
  .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
const esc = (s: string) => xmlSafe(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Written right to left when its first letter is.
export const rightToLeft = (s: string) =>
  /^[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}]/u.test(s.match(/\p{L}/u)?.[0] ?? '')

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

// Element order inside w:pPr and w:rPr is fixed by the format.
function para(text: string, style = '', bold = ''): string {
  const rtl = rightToLeft(bold || text)
  const run = (t: string, b: boolean) => t
    ? `<w:r>${b || rtl ? `<w:rPr>${b ? '<w:b/><w:bCs/>' : ''}${rtl ? '<w:rtl/>' : ''}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>` : ''
  const pPr = `${style ? `<w:pStyle w:val="${style}"/>` : ''}${rtl ? '<w:bidi/>' : ''}`
  return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${run(bold, true)}${run(text, false)}</w:p>`
}

function styles(): string {
  const style = (id: string, name: string, pPr: string, rPr: string, extra = '') =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/>${extra}<w:qFormat/><w:pPr>${pPr}</w:pPr><w:rPr>${rPr}</w:rPr></w:style>`
  const size = (n: number) => `<w:sz w:val="${n}"/><w:szCs w:val="${n}"/>`
  return `${XML}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Arial"/>${size(24)}<w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`
    + `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>`
    + style('Title', 'Title', '<w:spacing w:after="60"/>', `<w:b/><w:bCs/>${size(40)}`)
    + style('Heading1', 'heading 1', '<w:keepNext/><w:spacing w:before="320" w:after="100"/><w:outlineLvl w:val="0"/>', `<w:b/><w:bCs/>${size(28)}`, '<w:next w:val="Normal"/>')
    + style('ListBullet', 'List Bullet', '<w:numPr><w:numId w:val="1"/></w:numPr>', '')
    + style('Quiet', 'Quiet', '', `<w:color w:val="595959"/>${size(20)}`)
    + '</w:styles>'
}

/** The parts of the Word document, by path. */
export function docxParts(f: NotesFile): Record<string, string> {
  const body = [
    para(f.title, 'Title'),
    f.heldAt ? para(longDate(f.heldAt), 'Quiet') : '',
    ...f.sections.flatMap(s => [s.heading ? para(s.heading, 'Heading1') : '', ...s.points.map(p => para(p, 'ListBullet'))]),
    ...(f.reminders.length ? [para(REMINDERS_HEADING, 'Heading1'), ...f.reminders.map(r => para(r, 'ListBullet'))] : []),
    ...(f.words.length ? [para(WORDS_HEADING, 'Heading1'), ...f.words.map(w => para(`: ${w.definition}`, '', w.term))] : []),
    para(madeLine(f.edited), 'Quiet'),
  ].join('')
  const rel = (id: number, type: string, target: string) => `<Relationship Id="rId${id}" Type="http://schemas.openxmlformats.org/${type}" Target="${target}"/>`
  const rels = (inner: string) => `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${inner}</Relationships>`
  const word = 'application/vnd.openxmlformats-officedocument.wordprocessingml'
  return {
    '[Content_Types].xml': `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${word}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${word}.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="${word}.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    '_rels/.rels': rels(rel(1, 'officeDocument/2006/relationships/officeDocument', 'word/document.xml') + rel(2, 'package/2006/relationships/metadata/core-properties', 'docProps/core.xml')),
    'word/_rels/document.xml.rels': rels(rel(1, 'officeDocument/2006/relationships/styles', 'styles.xml') + rel(2, 'officeDocument/2006/relationships/numbering', 'numbering.xml')),
    'word/document.xml': `${XML}<w:document ${NS}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1304" w:right="1304" w:bottom="1304" w:left="1304" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    'word/styles.xml': styles(),
    'word/numbering.xml': `${XML}<w:numbering ${NS}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="454" w:hanging="284"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
    'docProps/core.xml': `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(f.title)}</dc:title><dc:creator>Demist</dc:creator></cp:coreProperties>`,
  }
}

export async function docx(f: NotesFile): Promise<Uint8Array<ArrayBuffer>> {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  for (const [path, text] of Object.entries(docxParts(f))) zip.file(path, text)
  return await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }) as Uint8Array<ArrayBuffer>
}
