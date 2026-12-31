/**
 * The breaches `scripts/checks/frontend/structure.mjs` found when a rule of its list
 * landed: each file with the kind of breach. Debt, paid off in the file.
 * A rule that a listed file no longer breaks fails until its line here goes, so
 * this list only shrinks and a new breach cannot hide behind it.
 *
 * Nothing is added here; a new breach is fixed where it is written.
 */
export const STRUCTURE_DEBT = [
  {
    path: 'apps/mobile/features/automations/sections/automations-list.tsx',
    kind: 'one-component-per-file',
  },
  { path: 'apps/mobile/features/bots/sections/bot-transcript.tsx', kind: 'later-failure-is-said' },
  {
    path: 'apps/mobile/features/organizations/screens/onboarding-workspace.tsx',
    kind: 'one-component-per-file',
  },
  { path: 'apps/mobile/features/tasks/sections/plan-board.tsx', kind: 'one-component-per-file' },
  { path: 'apps/mobile/features/tasks/sections/task-detail.tsx', kind: 'one-component-per-file' },
];
