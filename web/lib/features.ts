// Every new feature has a switch here, so it can be built, tried and taken
// away again without touching anyone's data.
//   'off'       nobody sees it, and the server refuses it
//   'internal'  only accounts with profiles.is_internal
//   'on'        everyone
// Pure, so the server and the pages read the same list.
export type FeatureState = 'off' | 'internal' | 'on'

export const FEATURES = {
  // Study groups and class notes (docs/designs/study-groups-master-sheet-plan.md).
  // The one feature not open to everyone (the rest opened 2026-12-24). Before
  // 'on': the six missing controls in docs/launch-drafts/online-safety-assessments.md,
  // the groups wording in the privacy policy and terms, and a run on real notes.
  groups: 'internal',
  // One page per lecture (/history/<id>) with Notes, Ask, Quiz, Words and
  // Transcript. The features below that live on it need it on too.
  lecture_page: 'on',
  edit_notes: 'on',        // change notes, add your own lines
  save_notes: 'on',        // Word and PDF
  note_lengths: 'on',      // one minute, short, full
  note_source: 'on',       // from a note to where it was said
  notes_language: 'on',    // notes in your own language
  simpler: 'on',           // explain one point more simply
  ask: 'on',               // ask your lecture
  note_quiz: 'on',         // quiz and flashcards from the notes
  search: 'on',            // across every lecture
  weak_spots: 'on',
  exam_sheet: 'on',
  // The six above that need our server's model (ask, note_quiz, note_lengths,
  // notes_language, simpler, exam_sheet), inside the Windows app too. They send
  // lecture text off the computer, so the app asks first (lib/serverAgreement.ts)
  // and the privacy policy says so once this is 'on'.
  desktop_study_tools: 'internal',
  deadlines: 'on',
  timetable: 'on',
  pick_up: 'on',           // Home: where you left off, and the recap
  video_mode: 'on',        // online lectures that pause
  caption_import: 'on',    // Panopto, Zoom and Teams caption files
  save_copy: 'on',         // keep a copy of a shared sheet
  rep_pack: 'on',          // poster and message for a course rep
} as const satisfies Record<string, FeatureState>

export type Feature = keyof typeof FEATURES

export function featureAllowed(f: Feature, isInternal: boolean): boolean {
  const state = FEATURES[f] as FeatureState
  return state === 'on' || (state === 'internal' && isInternal)
}
