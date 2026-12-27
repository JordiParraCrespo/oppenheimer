/**
 * The breaches `check-frontend-structure.mjs` found when a rule of its list
 * landed: each file with the rules it still breaks. Debt, paid off in the file.
 * A rule that a listed file no longer breaks fails until its line here goes, so
 * this list only shrinks and a new breach cannot hide behind it.
 *
 * Nothing is added here; a new breach is fixed where it is written.
 */
export const STRUCTURE_DEBT = new Map([
  [
    'apps/mobile/features/automations/sections/automations-list.tsx',
    ['one-component-per-file', 'later-failure-is-said'],
  ],
  ['apps/mobile/features/bots/sections/bot-transcript.tsx', ['later-failure-is-said']],
  ['apps/web/src/features/projects/components/project-dialog-shell.tsx', ['dialogs-in-dialogs']],
]);
