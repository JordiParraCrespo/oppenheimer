/**
 * What a folder unit of a module declares beyond its default, by its path
 * under `src/`. By default code outside a unit imports only its entry (the
 * file with the folder's name) and `<name>-skeleton`, and only the entry and
 * the hooks in the unit's `hooks/` read data or the router.
 *
 * - `exposes`: other files of the unit that code outside it may import, by
 *   their path in it (`hooks/use-runs-filters`).
 * - `reads`: private components that read data or the router themselves.
 *
 * `pnpm check:structure` fails an entry that names a unit or a file that is
 * not there.
 *
 * @type {Record<string, { exposes?: string[]; reads?: string[] }>}
 */
module.exports = {
  'automations/automations-sidebar': {
    reads: ['automations-sidebar-list', 'automation-sidebar-row'],
  },
  'automations/dialogs/automation-editor-dialog': {
    reads: ['automation-editor', 'new-automation', 'edit-automation', 'editor-where-step'],
  },
  'automations/dialogs/automation-editor-dialog/editor-trigger-step': {
    reads: ['github-trigger-card'],
  },
  'automations/screens/automation': {
    reads: ['automation-detail', 'automation-header'],
  },
  // Its filters live in the URL, which the runs page and an automation's page own.
  'automations/tables/runs-table': {
    exposes: ['lib/runs-search', 'hooks/use-runs-filters', 'hooks/use-run-period-label'],
    reads: ['runs-facets'],
  },
};
