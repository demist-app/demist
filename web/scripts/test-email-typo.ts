import { emailSuggestion } from '../lib/emailTypo'
const cases: [string, string | null][] = [
  ['a@gmail.com', null], ['a@gmial.com', 'a@gmail.com'], ['a@gmaill.com', 'a@gmail.com'], ['a@gmail.co', 'a@gmail.com'], ['a@gmail.con', 'a@gmail.com'],
  ['A.B@iclould.com', 'a.b@icloud.com'], ['a@icloud.co', 'a@icloud.com'], ['a@hotnail.co.uk', 'a@hotmail.co.uk'], ['a@outlok.com', 'a@outlook.com'],
  ['a@ucl.ac.uk', null], ['a@student.gla.ac.uk', null], ['a@mail.com', null], ['a@demist.app', null], ['a@live.ac.uk', null], ['a@qmul.ac.uk', null],
  ['a@gmx.com', null], ['a@lse.ac.uk', null], ['a@kcl.ac.uk', null], ['a@yahoo.fr', null], ['a@hotmail.fr', null], ['a@outlook.fr', null], ['a@live.nl', null], ['a@hotmail.it', null], ['a@outlook.de', null],
  ['', null], ['a@', null], ['gmial.com', null],
]
let bad = 0
for (const [i, want] of cases) { const got = emailSuggestion(i); if (got !== want) { bad++; console.log('FAIL', i, got, 'wanted', want) } }
console.log(bad ? `${bad} failed` : `${cases.length} passed`); process.exit(bad ? 1 : 0)
