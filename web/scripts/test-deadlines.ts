// npx tsx scripts/test-deadlines.ts   (from web/)
// A wrong date on a deadlines list is worse than none, so most of these are
// sentences that must give nothing.
import { parseDue, parseTime, isDeadline, titleFor, keyFor, suggestionsFrom, dueWords, daysTo, inOrder } from '../lib/deadlines'

let bad = 0, n = 0
const eq = (got: unknown, want: unknown, what: string) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}\n   got ${JSON.stringify(got)} want ${JSON.stringify(want)}`) } }

// Lecture on Thursday 14 January 2027 unless said otherwise.
const THU = '2027-01-14'
const due: [string, string | null, string?][] = [
  // Weekdays
  ['The essay is due on Friday', '2027-01-15'],
  ['It is due by Monday at noon', '2027-01-18'],
  ['due next Tuesday', '2027-01-19'],
  ['due next Friday', '2027-01-22'],
  ['due next Friday', '2027-01-22', '2027-01-11'],                 // said on a Monday: the week after
  ['due next Monday', '2027-01-18', '2027-01-17'],                 // said on a Sunday
  ['due this Friday', '2027-01-15'],
  ['due this Friday', '2027-01-15', '2027-01-15'],                 // said on that Friday
  ['due on Friday', '2027-01-22', '2027-01-15'],                   // "on Friday", said on a Friday
  ['due Friday next week', '2027-01-22'],
  ['it needs handing in next week on Wednesday', '2027-01-20'],
  ['due a week on Friday', '2027-01-22'],
  ['due Friday week', '2027-01-22'],
  ['due Tuesday after next', '2027-01-26'],
  ['due on Friday in two weeks', '2027-01-29'],
  ['due in two weeks on Friday', '2027-01-29'],
  ['due in Friday’s seminar', '2027-01-15'],
  ['The deadline was last Friday', null],
  ['last Friday was the deadline but it is now next Friday', '2027-01-22'],
  ['due every Friday', null],
  ['You sat the test and the sun came out, it is due soon', null],
  // Which of two days
  ['On Monday we will look at the essay, which is due on Friday', '2027-01-15'],
  ['The deadline has moved from Friday to Monday', '2027-01-18'],
  ['Submit between Monday and Friday', null],
  ['It is due Monday or Tuesday', null],
  // Weeks
  ['in two weeks', '2027-01-28'], ['in a week', '2027-01-21'], ['in 10 days', '2027-01-24'], ['in a fortnight', '2027-01-28'],
  ['two weeks from today', '2027-01-28'], ['in two or three weeks', null], ['in a week or two', null], ['in a couple of weeks', null],
  ['due in week 9', null], ['due Friday of week 9', null], ['due week nine on Friday', null], ['due Friday of reading week', null], ['due next week', null], ['due at the end of term', null],
  ['due tomorrow', '2027-01-15'], ['due the day after tomorrow', '2027-01-16'], ['due tonight at midnight', '2027-01-14'],
  // Day and month
  ['by the 12th of March', '2027-03-12'], ['by the twelfth of March', '2027-03-12'], ['on March 12th', '2027-03-12'], ['on March the 12th', '2027-03-12'],
  ['12 March 2027', '2027-03-12'], ['the twenty first of February', '2027-02-21'], ['thirty first of March', '2027-03-31'], ['Friday the 12th of March', '2027-03-12'], ['Friday 12 March', '2027-03-12'],
  ['Thursday the 12th of March', null],                            // the 12th is a Friday
  ['by 3 May', '2027-05-03'], ['Chapter 5 may be due soon', null], ['you may 2 weeks before', null],
  ['31 February', null], ['the 30th of February', null], ['30 April', '2027-04-30'], ['31 April', null], ['29 February', null],
  ['29 February', '2028-02-29', '2028-02-01'],
  ['due 12 March 2025', null], ['due 12 March 2031', null],
  ['the 10th of January', null],                                   // four days ago, not next year
  // Across the end of a month and a year
  ['due on Friday', '2027-01-01', '2026-12-31'], ['due in two weeks', '2027-01-11', '2026-12-28'], ['due on the 8th of January', '2027-01-08', '2026-12-10'],
  ['due next Monday', '2027-01-04', '2026-12-30'], ['due tomorrow', '2028-02-29', '2028-02-28'], ['due tomorrow', '2027-03-01', '2027-02-28'], ['due Friday', '2026-05-01', '2026-04-27'],
  // The day alone
  ['due on the 20th', '2027-01-20'], ['due on the 3rd.', '2027-02-03'], ['due on the 31st', '2027-03-31', '2027-02-10'],
  ['due by the 5th of next month', '2027-02-05'], ['due Friday the 15th', '2027-01-15'], ['due Friday the 20th', null],
  ['submit by the second lecture', null], ['on the first page of your essay', null], ['hand in the first draft', null],
  // Digits
  ['due 15/03', '2027-03-15'], ['due 03/15', '2027-03-15'], ['due 3/4', null], ['due 04/03/2027', null], ['due 3/3', '2027-03-03'], ['due 25/12/27', '2027-12-25'], ['due 2027-02-05', '2027-02-05'],
  ['the library is open 24/7', null], ['worth 18/20', null], ['three out of 3/4', null], ['due 31/02', null],
  // Numbers that are not dates
  ['It is worth 20 marks and 2,000 words', null], ['read pages 12 to 30', null], ['due at 5', null], ['due Friday at 5pm', '2027-01-15'], ['by 12 noon on Friday', '2027-01-15'], ['by 4pm on 12 March', '2027-03-12'],
  ['', null], ['due', null],
]
for (const row of due) eq(parseDue(row[0], row[2] ?? THU), row[1], `parseDue("${row[0]}", ${row[2] ?? THU})`)
eq(parseDue('due tomorrow', new Date(2027, 0, 14, 23, 30)), '2027-01-15', 'a late evening lecture uses the student’s own day')
eq(parseDue('due Friday', 'rubbish'), null, 'a bad lecture date gives nothing')

eq(parseTime('due Friday at 5pm'), '17:00', 'time 5pm'); eq(parseTime('by 12 noon'), '12:00', 'noon'); eq(parseTime('by 11.59 p.m. on Friday'), '23:59', '11.59 p.m.')
eq(parseTime('due at 5'), null, 'at 5 could be either'); eq(parseTime('by 17:00'), '17:00', '17:00'); eq(parseTime('from 9am to 5pm'), null, 'two times'); eq(parseTime('12am'), '00:00', '12am')

const yes = ['The essay is due on the twelfth of March at noon.', 'Your lab report is due next Tuesday.', 'Please submit your coursework through Turnitin by Friday.', 'The deadline for the project is the 3rd of May.',
  'You need to hand it in by Monday.', 'Hand in your problem sheets in Friday’s seminar.', 'The exam is on the 18th of May.', 'So remember the deadline for your essay is in week 9.', 'It’s due on Friday at noon.', 'Your essay isn’t due until Friday.']
const no = ['For next week please read chapter four.', 'The seminar on Thursday has moved to room G14.', 'This will come up on the exam.', 'The word limit is 2,000 words.', 'The rise in unemployment is due to the war.', 'The essay was due last Friday.',
  'When is your essay due?', 'The soldiers had to submit to the king.', 'The deadline for the treaty has passed.', 'Is the exam question about memory?', 'The heat is due to friction in this layer.', 'Your essay is not due on Friday.', 'The exam will cover all ten weeks.']
for (const s of yes) eq(isDeadline(s, THU), true, `deadline: ${s}`)
for (const s of no) eq(isDeadline(s, THU), false, `not a deadline: ${s}`)

eq(titleFor('Okay so your first lab report is due on Friday at 5pm.'), 'First lab report, by 17:00', 'title'); eq(titleFor('Assignment 2 is due Friday'), 'Assignment 2', 'title number'); eq(titleFor('Hand it in by Monday'), 'Something to hand in', 'title unknown')

const T = 'Right, so memory is a process. The essay is due on Friday at noon. For next week please read chapter four. The essay is due on Friday at noon. The exam is on the 18th of May. The lab report was due last week.'
const l = { id: 'aaaa', subject: 'Memory', started_at: '2027-01-14T10:00:00Z', transcript: T }
const first = suggestionsFrom([l], [], '2027-01-14')
eq(first.map(s => [s.title, s.due]), [['Essay, by 12:00', '2027-01-15'], ['Exam', '2027-05-18']], 'suggestions from a lecture')
eq(suggestionsFrom([l], [{ key: first[0].key, due_on: null, title: 'hidden' }], '2027-01-14').map(s => s.title), ['Exam'], 'a refused sentence is not offered again')
eq(suggestionsFrom([l], [], '2027-02-01').map(s => s.title), ['Exam'], 'nothing offered once its day has gone')
eq(suggestionsFrom([l, { ...l, id: 'bbbb', started_at: '2027-01-13T10:00:00Z' }], [], '2027-01-14').length, 2, 'the same essay from two lectures is offered once')
eq(suggestionsFrom([{ ...l, transcript: null }], [], THU), [], 'no transcript')
eq(keyFor('aaaa', 'The essay is due.') === keyFor('aaaa', 'the essay is due'), true, 'key ignores case and stops')
eq(keyFor('aaaa', 'The essay is due.') === keyFor('bbbb', 'The essay is due.'), false, 'key differs by lecture'); eq(keyFor('a', 'essay').includes('essay'), false, 'key holds no words')

eq([dueWords('2027-01-14', THU), dueWords('2027-01-15', THU), dueWords('2027-01-12', THU), dueWords(null, THU), dueWords('2027-01-22', THU)], ['Today', 'Tomorrow', 'Was due Tue 12 Jan', 'No date yet', 'Fri 22 Jan'], 'wording')
eq([daysTo('2027-03-29', '2027-03-27'), daysTo('2026-12-31', '2027-01-01'), daysTo(null, THU)], [2, -1, null], 'days across the clock change and new year')
const d = (id: string, due_on: string | null, status = 'open') => ({ id, due_on, status, title: id, key: id, quote: null, module: null, session_id: null }) as never
eq(inOrder([d('c', null), d('b', '2027-02-01'), d('a', '2027-01-01'), d('x', '2026-01-01', 'done'), d('y', null, 'hidden')]).map((x: { id: string }) => x.id), ['a', 'b', 'c'], 'order')

console.log(bad ? `${bad} of ${n} failed` : `${n} checks passed`); process.exit(bad ? 1 : 0)
