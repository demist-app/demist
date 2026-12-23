// Every new feature has a switch here, so it can be built, tried and taken
// away again without touching anyone's data.
//   'off'       nobody sees it, and the server refuses it
//   'internal'  only accounts with profiles.is_internal
//   'on'        everyone
// Pure, so the server and the pages read the same list.
export type FeatureState = 'off' | 'internal' | 'on'

export const FEATURES = {
  // Study groups and class notes (docs/designs/study-groups-master-sheet-plan.md).
  // Before 'on': privacy policy and terms, Online Safety Act risk assessment,
  // and a run on real notes.
  groups: 'internal',
  // One page per lecture (/history/<id>) with Notes, Ask, Quiz, Words and
  // Transcript. The features below that live on it need it on too.
  lecture_page: 'internal',
  edit_notes: 'internal',        // change notes, add your own lines
  save_notes: 'internal',        // Word and PDF
  note_lengths: 'internal',      // one minute, short, full
  note_source: 'internal',       // from a note to where it was said
  notes_language: 'internal',    // notes in your own language
  simpler: 'internal',           // explain one point more simply
  ask: 'internal',               // ask your lecture
  note_quiz: 'internal',         // quiz and flashcards from the notes
  search: 'internal',            // across every lecture
  weak_spots: 'internal',
  exam_sheet: 'internal',
  deadlines: 'internal',
  timetable: 'internal',
  pick_up: 'internal',           // Home: where you left off, and the recap
  video_mode: 'internal',        // online lectures that pause
  caption_import: 'internal',    // Panopto, Zoom and Teams caption files
  save_copy: 'internal',         // keep a copy of a shared sheet
  rep_pack: 'internal',          // poster and message for a course rep
} as const satisfies Record<string, FeatureState>

export type Feature = keyof typeof FEATURES

export function featureAllowed(f: Feature, isInternal: boolean): boolean {
  const state = FEATURES[f] as FeatureState
  return state === 'on' || (state === 'internal' && isInternal)
}
