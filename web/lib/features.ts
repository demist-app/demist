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
} as const satisfies Record<string, FeatureState>

export type Feature = keyof typeof FEATURES

export function featureAllowed(f: Feature, isInternal: boolean): boolean {
  const state = FEATURES[f] as FeatureState
  return state === 'on' || (state === 'internal' && isInternal)
}
