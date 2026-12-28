import type { AutomationDraft } from '../../lib/automation-draft';

/** What the Where it runs step may change of the draft. */
export type WherePatch = Partial<
  Pick<AutomationDraft, 'projectId' | 'repositoryKeys' | 'place' | 'hostId' | 'agent' | 'model'>
>;
