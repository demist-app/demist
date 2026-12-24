// npx tsx scripts/test-timetable.ts   (from web/)
// Calendar files as the real exporters write them, and the ways they go wrong.
process.env.TZ = 'Europe/London'
import { readCalendar, groupClasses, toSave, outdated, byHand, moduleOf, type ReadResult } from '../lib/timetable'
import { classAt, classToApply, sameModule, recordingName, setClasses, noteSubjectChoice, type ClassEntry } from '../lib/classNow'

let bad = 0, n = 0
const eq = (got: unknown, want: unknown, what: string) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}\n   got ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`) } }
const now = new Date('2027-01-14T12:00:00Z')   // a Thursday
const cal = (body: string, head = 'PRODID:-//Test//EN') => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${head}\r\n${body.trim().replace(/\r?\n/g, '\r\n')}\r\nEND:VCALENDAR\r\n`
const ev = (lines: string) => `BEGIN:VEVENT\n${lines.trim()}\nEND:VEVENT`
const read = (body: string, head?: string, o = {}) => { const r = readCalendar(cal(body, head), { now, localZone: 'Europe/London', ...o }); if (!r.ok) throw new Error(r.why); return r }
const starts = (r: ReadResult): string[] => (r.ok ? r.entries.map(e => e.starts_at.slice(0, 16)) : [r.why])
const wall = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'short', hour: '2-digit', minute: '2-digit' })

// ── Names of time zones. The same 10:00 lecture in each, before and after 28 March.
const weekly = (tz: string) => ev(`UID:w1\nSUMMARY:Memory (Lecture)\nLOCATION:Room 4\\, Main Building\nDTSTART${tz}:20270115T100000\nDTEND${tz}:20270115T110000\nRRULE:FREQ=WEEKLY;COUNT=15`)
for (const tz of [';TZID=Europe/London', ';TZID=GMT Standard Time', ';TZID="GMT Standard Time"', ';TZID=/freeassociation.sourceforge.net/Europe/London', '', ';TZID="(UTC+00:00) Dublin, Edinburgh, Lisbon, London"', ';TZID=Nonsense Zone']) {
  const r = read(weekly(tz))
  eq(r.entries.length, 15, `15 weeks ${tz}`)
  eq([...new Set(r.entries.map(e => wall(e.starts_at)))], ['Fri 10:00'], `stays 10:00 through the clock change ${tz}`)
  eq([r.entries[9].starts_at, r.entries[11].starts_at], ['2027-03-19T10:00:00.000Z', '2027-04-02T09:00:00.000Z'], `real times ${tz}`)
}
eq(read(weekly('')).entries[0].location, 'Room 4, Main Building', 'escaped comma')
// Outlook's own rules when the zone has a name nobody knows.
const custom = `BEGIN:VTIMEZONE\nTZID:Customized Time Zone\nBEGIN:STANDARD\nDTSTART:16010101T020000\nTZOFFSETFROM:+0100\nTZOFFSETTO:+0000\nRRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=10\nEND:STANDARD\nBEGIN:DAYLIGHT\nDTSTART:16010101T010000\nTZOFFSETFROM:+0000\nTZOFFSETTO:+0100\nRRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=3\nEND:DAYLIGHT\nEND:VTIMEZONE\n`
const c = read(custom + weekly(';TZID=Customized Time Zone'), undefined, { localZone: 'Asia/Tokyo' })
eq([c.entries[0].starts_at, c.entries[11].starts_at], ['2027-01-15T10:00:00.000Z', '2027-04-02T09:00:00.000Z'], 'the file’s own clock-change rules')
const gmt = read(custom.replace('Customized Time Zone', 'GMT') + weekly(';TZID=GMT'))
eq(gmt.entries[11].starts_at, '2027-04-02T09:00:00.000Z', 'a zone called GMT that does change its clocks')
eq(read(weekly(';TZID=UTC')).entries[11].starts_at, '2027-04-02T10:00:00.000Z', 'UTC never changes')
eq(read(weekly(''), 'X-WR-TIMEZONE:America/New_York').entries[0].starts_at, '2027-01-15T15:00:00.000Z', 'the calendar’s own zone for times with none')
eq(read(weekly(';TZID=Eastern Standard Time')).entries[0].starts_at, '2027-01-15T15:00:00.000Z', 'Windows name for New York')
eq(starts(read(ev('UID:z\nSUMMARY:A lecture\nDTSTART:20270201T093000Z\nDTEND:20270201T103000Z'))), ['2027-02-01T09:30'], 'Z')

// ── Repeats
const rule = (r: string, extra = '', start = '20270118T100000') => starts(read(ev(`UID:r\nSUMMARY:X lecture\nDTSTART;TZID=Europe/London:${start}\nDURATION:PT1H\nRRULE:${r}\n${extra}`)))
eq(rule('FREQ=WEEKLY;COUNT=3'), ['2027-01-18T10:00', '2027-01-25T10:00', '2027-02-01T10:00'], 'COUNT')
eq(rule('FREQ=WEEKLY;INTERVAL=2;COUNT=3'), ['2027-01-18T10:00', '2027-02-01T10:00', '2027-02-15T10:00'], 'every other week')
eq(rule('FREQ=WEEKLY;BYDAY=MO,TH;COUNT=4'), ['2027-01-18T10:00', '2027-01-21T10:00', '2027-01-25T10:00', '2027-01-28T10:00'], 'two days')
eq(rule('FREQ=WEEKLY;BYDAY=TH,MO;INTERVAL=2;COUNT=4', '', '20270121T100000'), ['2027-01-21T10:00', '2027-02-01T10:00', '2027-02-04T10:00', '2027-02-15T10:00'], 'two days every other week, starting midweek')
eq(rule('FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,SU;WKST=MO;COUNT=4', '', '20270119T100000'), ['2027-01-19T10:00', '2027-01-24T10:00', '2027-02-02T10:00', '2027-02-07T10:00'], 'week starts Monday (RFC example)')
eq(rule('FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,SU;WKST=SU;COUNT=4', '', '20270119T100000'), ['2027-01-19T10:00', '2027-01-31T10:00', '2027-02-02T10:00', '2027-02-14T10:00'], 'week starts Sunday (RFC example)')
eq(rule('FREQ=WEEKLY;UNTIL=20270201T100000Z').length, 3, 'UNTIL in UTC, last one included')
eq(rule('FREQ=WEEKLY;UNTIL=20270201').length, 3, 'UNTIL a date, last one included')
eq(rule('FREQ=WEEKLY;UNTIL=20270201T095959').length, 2, 'UNTIL just before')
eq(rule('FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR;COUNT=6'), ['2027-01-18T10:00', '2027-01-19T10:00', '2027-01-20T10:00', '2027-01-21T10:00', '2027-01-22T10:00', '2027-01-25T10:00'], 'every weekday')
eq(rule('FREQ=WEEKLY;COUNT=20', '', '20261005T100000').length, 5, 'COUNT counts the weeks already gone')
const forever = rule('FREQ=WEEKLY', '', '20200106T100000')
eq([forever[0], forever.at(-1)], ['2027-01-18T10:00', '2027-07-12T09:00'], 'no end: six months and no further')
eq(rule('FREQ=WEEKLY;COUNT=4', 'EXDATE;TZID=Europe/London:20270125T100000,20270201T100000'), ['2027-01-18T10:00', '2027-02-08T10:00'], 'EXDATE list')
eq(rule('FREQ=WEEKLY;COUNT=3', 'EXDATE:20270125T100000Z'), ['2027-01-18T10:00', '2027-02-01T10:00'], 'EXDATE in UTC')
eq(rule('FREQ=WEEKLY;COUNT=3', 'EXDATE;VALUE=DATE:20270125'), ['2027-01-18T10:00', '2027-02-01T10:00'], 'EXDATE a date')
eq(rule('FREQ=WEEKLY;COUNT=1', 'RDATE;TZID=Europe/London:20270120T100000'), ['2027-01-18T10:00', '2027-01-20T10:00'], 'RDATE')
const monthly = read(ev('UID:m\nSUMMARY:X\nDTSTART:20270118T100000\nRRULE:FREQ=MONTHLY;BYDAY=3MO'))
eq([monthly.entries.length, monthly.onceOnly], [1, 1], 'monthly: first date only, and counted so the student is told')
eq(rule('FREQ=WEEKLY;INTERVAL=0;COUNT=2').length, 2, 'INTERVAL 0 does not hang'); eq(rule('nonsense').length, 1, 'broken rule'); eq(rule('FREQ=WEEKLY;UNTIL=soon;COUNT=2').length, 2, 'broken UNTIL')
eq(rule('FREQ=WEEKLY', '', '19010107T100000').length, 26, 'a start in 1901')

// ── One week changed or called off
const master = 'UID:c\nSUMMARY:Memory lecture\nDTSTART;TZID=Europe/London:20270118T100000\nDTEND;TZID=Europe/London:20270118T110000\nRRULE:FREQ=WEEKLY;COUNT=3'
eq(starts(read(ev(master) + '\n' + ev('UID:c\nRECURRENCE-ID;TZID=Europe/London:20270125T100000\nSUMMARY:Memory lecture\nLOCATION:New room\nDTSTART;TZID=Europe/London:20270126T140000\nDTEND;TZID=Europe/London:20270126T150000'))), ['2027-01-18T10:00', '2027-01-26T14:00', '2027-02-01T10:00'], 'one week moved')
eq(starts(read(ev('UID:c\nRECURRENCE-ID:20270125T100000Z\nSUMMARY:Memory lecture\nDTSTART:20270126T140000Z\nDTEND:20270126T150000Z') + '\n' + ev(master))), ['2027-01-18T10:00', '2027-01-26T14:00', '2027-02-01T10:00'], 'the change listed before the class')
eq(starts(read(ev(master) + '\n' + ev('UID:c\nRECURRENCE-ID;TZID=Europe/London:20270125T100000\nSTATUS:CANCELLED\nSUMMARY:Memory lecture\nDTSTART;TZID=Europe/London:20270125T100000'))), ['2027-01-18T10:00', '2027-02-01T10:00'], 'one week cancelled')
eq(starts(read(ev(master + '\nSTATUS:CANCELLED'))), [], 'all cancelled'); eq(starts(read(ev(master.replace('Memory', 'Canceled: Memory')))), [], 'cancelled in the title'); eq(starts(read(ev(master), 'METHOD:CANCEL'))
, [], 'a cancellation file')

// ── What each exporter does
const folded = read(ev('UID:f\nSUMMARY:PSYC10211 Cognitive Psychol\n ogy\\, part 2 (Lec\n\tture)\nDTSTART:20270118T100000\nDTEND:20270118T110000\nBEGIN:VALARM\nTRIGGER:-PT10M\nDESCRIPTION:Reminder\nDTSTART:19990101T000000\nEND:VALARM'))
eq([folded.entries[0].title, folded.entries[0].module, folded.entries.length], ['PSYC10211 Cognitive Psychology, part 2 (Lecture)', 'PSYC10211 Cognitive Psychology, part 2', 1], 'folded lines, and an alarm inside the event')
const celcat = read(ev('UID:1\nSUMMARY:Lecture\nDESCRIPTION:Module: PSYC10211 Cognitive Psychology\\nStaff: Dr A\\nRoom: 1\nDTSTART:20270118T100000\nDTEND:20270118T110000'), 'PRODID:-//CELCAT//EN')
eq([celcat.entries[0].module, groupClasses(celcat.entries, celcat.timetableFile)[0].looksLikeClass], ['PSYC10211 Cognitive Psychology', true], 'CELCAT: the title says only Lecture')
eq(read(ev('UID:same\nSUMMARY:Alpha lecture\nDTSTART:20270118T100000') + ev('UID:same\nSUMMARY:Beta lecture\nDTSTART:20270118T100000').replace('BEGIN', '\nBEGIN')).entries.map(e => e.uid !== 'same'), [false, true], 'one id for every event: both kept')
eq(read(ev('UID:u\nSEQUENCE:1\nSUMMARY:X lecture\nLOCATION:Old\nDTSTART:20270118T100000') + '\n' + ev('UID:u\nSEQUENCE:2\nSUMMARY:X lecture\nLOCATION:New\nDTSTART:20270118T100000')).entries.map(e => e.location), ['New'], 'the later version of the same event')
const allDay = read(ev('UID:a\nSUMMARY:Reading week\nDTSTART;VALUE=DATE:20270215\nDTEND;VALUE=DATE:20270220') + '\n' + ev(master))
eq([allDay.allDay, allDay.entries.length], [1, 3], 'all-day events are not classes')
eq(read(ev('SUMMARY:No id lecture\nDTSTART:20270118T100000')).entries.length, 1, 'no UID'); eq(read(ev(`UID:${'x'.repeat(900)}\nSUMMARY:L\nDTSTART:20270118T100000`)).entries[0].uid.length <= 400, true, 'a very long id fits')
eq(read(ev('UID:b\nSUMMARY:X\nDTSTART:garbage') + '\n' + ev(master)).unreadable, 1, 'one broken event does not lose the rest')
eq(read(ev('UID:e\nSUMMARY:X lecture\nDTSTART:20270118T100000\nDTEND:20270118T090000')).entries[0].ends_at, null, 'ends before it starts')
eq(read(ev('UID:p\nSUMMARY:X lecture\nDTSTART:20261118T100000\nDTEND:20261118T110000')).entries.length, 0, 'past classes are left out')

// ── Private events
const mixed = read([ev(master), ev('UID:g\nSUMMARY:Therapy\nDTSTART:20270119T100000\nRRULE:FREQ=WEEKLY'), ev('UID:h\nSUMMARY:Lab results GP\nDTSTART:20270119T120000'), ev('UID:i\nSUMMARY:Flight BA2490\nDTSTART:20270120T120000'), ev('UID:k\nCLASS:PRIVATE\nSUMMARY:Memory tutorial\nDTSTART:20270120T120000\nRRULE:FREQ=WEEKLY')].join('\n'))
const groups = groupClasses(mixed.entries, mixed.timetableFile)
eq(groups.filter(g => g.looksLikeClass).map(g => g.title), ['Memory lecture'], 'only what is plainly a class is ticked for them')
eq(groups[0].when, 'Mondays 10:00', 'when, in words')
eq([...new Set(toSave(groups, new Set(['memory lecture'])).entries.map(e => e.title))], ['Memory lecture'], 'only what is ticked is saved')
eq(Object.keys(toSave(groups, new Set(['memory lecture'])).entries[0]).sort(), ['ends_at', 'location', 'module', 'starts_at', 'title', 'uid'], 'nothing extra is sent')
eq([toSave(groups, new Set(['therapy']), 5).entries.length, toSave(groups, new Set(['therapy']), 5).left], [5, 21], 'no more than there is room for, and the rest counted')

// ── Files that are not calendars, and big ones
const why = (t: string) => { const r = readCalendar(t, { now }); return r.ok ? 'ok' : r.why }
eq([why(''), why('<html>Please sign in</html>'), why('PK\u0003\u0004zzz'), why(cal('')), why('x'.repeat(5 * 1024 * 1024 + 1))], ['not_calendar', 'not_calendar', 'zip', 'empty', 'too_big'], 'junk')
eq(why(cal(ev(master)).slice(0, 170)), 'empty', 'cut off in the middle'); eq(why('\uFEFF' + cal(ev(master))), 'ok', 'starts with a byte order mark'); eq(why(cal(ev(master)).replace(/\r\n/g, '\n')), 'ok', 'plain line ends')
eq(why('BEGIN:VCALENDAR\n' + 'BEGIN:VEVENT\n'.repeat(5000)), 'empty', 'never closed')
const one = (i: number) => ev(`UID:big${i}\nSUMMARY:Class ${i} lecture\nDESCRIPTION:${'words '.repeat(40)}\nDTSTART;TZID=Europe/London:20260105T100000\nDTEND;TZID=Europe/London:20260105T110000\nRRULE:FREQ=WEEKLY`)
const big = cal(Array.from({ length: 12_000 }, (_, i) => one(i)).join('\n')), t0 = Date.now(), b = readCalendar(big, { now, localZone: 'Europe/London' })
eq([b.ok && b.entries.length], [20_000], 'a huge file stops at the limit'); console.log(`${(big.length / 1e6).toFixed(1)} MB read in ${Date.now() - t0} ms`)
eq(Date.now() - t0 < 6000, true, 'a huge file is read in reasonable time')

// ── Importing again
const saved = (r: ReadResult) => (r.ok ? r.entries.map((e, i) => ({ ...e, id: String(i) })) : []) as ClassEntry[]
const before = saved(read(ev(master)))
eq(outdated(before, saved(read(ev(master))), now.getTime()), [], 'the same file twice: nothing to remove')
eq(outdated(before, saved(read(ev(master.replaceAll('T10', 'T12').replaceAll('T11', 'T13')))), now.getTime()).length, 3, 'moved to 12:00: the old times go')
eq(outdated([{ ...before[0], uid: 'by-hand' }], saved(read(ev(master))), now.getTime()), [], 'classes from elsewhere are left alone')

// ── By hand
const hand = byHand({ title: ' Memory  lecture ', room: 'B1', date: '2027-03-22', start: '10:00', end: '11:30', until: '2027-04-06' }, 'h')
eq(hand.map(e => [e.starts_at, e.ends_at]), [['2027-03-22T10:00:00.000Z', '2027-03-22T11:30:00.000Z'], ['2027-03-29T09:00:00.000Z', '2027-03-29T10:30:00.000Z'], ['2027-04-05T09:00:00.000Z', '2027-04-05T10:30:00.000Z']], 'weekly by hand, through the clock change')
eq([byHand({ title: 'X', room: '', date: '2027-03-22', start: '10:00', end: '10:00', until: null }, 'h'), byHand({ title: ' ', room: '', date: '2027-03-22', start: '10:00', end: '11:00', until: null }, 'h')], [[], []], 'nonsense by hand gives nothing')
eq(byHand({ title: 'X', room: '', date: '2027-01-22', start: '10:00', end: '11:00', until: '2030-01-01' }, 'h').length <= 27, true, 'by hand: six months at most')

// ── Module names
for (const [t, want] of [['Memory (Lecture)', 'Memory'], ['Lecture: Memory', 'Memory'], ['PSYC10211/LEC/01 Memory', 'PSYC10211 Memory'], ['Memory - Seminar Group 3', 'Memory'], ['Memory', 'Memory'], ['Lecture', 'Lecture'], ['Collaborative design', 'Collaborative design'], ['Semantics Lec', 'Semantics'], ['Maths 2', 'Maths 2']] as const) eq(moduleOf(t), want, `module of ${t}`)
for (const [a, x, want] of [['Memory', 'memory lecture', true], ['PSYC10211 Memory', 'PSYC 10211', true], ['Psychology', 'Cognitive Psychology', false], ['Maths 1', 'Maths 2', false], ['PSYC10211 Memory', 'PSYC10212 Memory', false], ['PSYC10211 Memory', 'Memory', true], ['', 'Memory', false], ['Lecture', 'Seminar', false], ['Biologie végétale', 'biologie vegetale', true]] as const) eq(sameModule(a, x), want, `same module: ${a} / ${x}`)

// ── Which class is on
const at = (s: string) => Date.parse(`2027-01-18T${s}:00Z`), cls = (id: string, a: string, e: string | null, m = id) => ({ id, uid: id, title: `${m} lecture`, module: m, location: null, starts_at: `2027-01-18T${a}:00Z`, ends_at: e && `2027-01-18T${e}:00Z` }) as ClassEntry
const day = [cls('Memory', '09:00', '10:00'), cls('Stats', '10:00', '11:00'), cls('Ethics', '14:00', null)]
eq(['08:44', '08:45', '09:20', '09:44', '09:46', '10:30', '11:00', '13:50', '14:59', '15:00'].map(t => classAt(day, at(t))?.id ?? null), [null, 'Memory', 'Memory', 'Memory', 'Stats', 'Stats', null, 'Ethics', 'Ethics', null], 'the class on now')
eq(classAt([cls('A1', '09:00', '10:00', 'Memory'), cls('B1', '09:00', '10:00', 'Stats')], at('09:10')), null, 'two at once: no guess')
eq([classToApply(at('09:10'), day, 0)?.id, classToApply(at('09:10'), day, at('08:55')), classToApply(at('10:05'), day, at('08:55'))?.id], ['Memory', null, 'Stats'], 'a module picked by hand is left alone, until the next class')
eq(recordingName('Memory', at('09:10')), null, 'with nothing loaded there is no name')
setClasses(day); noteSubjectChoice(0)
eq([recordingName('memory', at('09:10')), recordingName('Biology', at('09:10')), recordingName('', at('09:10')), recordingName('Memory', at('12:00'))], ['Memory lecture', null, null, null], 'a recording is named only when its module is the class’s')
setClasses([{ id: 'x' } as ClassEntry, null as never]); eq(recordingName('Memory', at('09:10')), null, 'bad data can never stop a recording')

console.log(bad ? `${bad} of ${n} failed` : `${n} checks passed`); process.exit(bad ? 1 : 0)
