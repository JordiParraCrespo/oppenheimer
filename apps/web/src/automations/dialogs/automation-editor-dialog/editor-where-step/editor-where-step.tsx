import { FieldDescription } from '@oppenheimer/design-system-web';
import type { AutomationDraft } from '@oppenheimer/frontend-consumer';
import { useProject } from '@oppenheimer/frontend-consumer/react';
import { AUTOMATION_PLACE_RULES } from '@oppenheimer/shared/automations';
import { useTranslation } from 'react-i18next';
import type { WherePatch } from './lib/where-patch';
import { WhereCode } from './where-code';
import { WhereRunsOn } from './where-runs-on';

/**
 * The editor's Where it runs step: Code (the project and which of its
 * repositories), then Runs on (where, the host, the agent and its model),
 * each a hairline card of rows with the pick on the right. The picked project
 * is read here because both use it: Code names it, and Runs on falls back to
 * its default host.
 */
export function EditorWhereStep({
  draft,
  onChange,
}: {
  draft: AutomationDraft;
  onChange: (patch: WherePatch) => void;
}) {
  const { t } = useTranslation();
  const projectRead = useProject(draft.projectId ?? undefined);

  return (
    <div className="flex flex-col gap-5">
      <WhereCode draft={draft} projectRead={projectRead} onChange={onChange} />
      <WhereRunsOn
        draft={draft}
        projectHostId={projectRead.data?.defaultHostId}
        onChange={onChange}
      />
      <FieldDescription>
        {AUTOMATION_PLACE_RULES[draft.place].host === 'runs'
          ? t('automations.editor.branchHint')
          : t('automations.editor.cloudHint')}
      </FieldDescription>
    </div>
  );
}
