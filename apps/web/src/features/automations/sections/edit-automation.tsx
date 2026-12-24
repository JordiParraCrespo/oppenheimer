import { useSuspenseAutomation } from '@oppenheimer/frontend-consumer/react';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAutomationSave } from '../hooks/use-automation-save';
import { draftOf, toUpdateInput } from '../lib/automation-draft';
import { AutomationEditor } from './automation-editor';

/**
 * Edit automation, in `AutomationEditorDialog`'s `QueryState.Data`: the
 * automation read under Suspense seeds the draft once, then the editor owns
 * it. The save names the version that draft was made from, so one over
 * somebody else's is refused, and the editor stays open saying so.
 */
export function EditAutomation({
  automationId,
  onClose,
  onSaved,
}: {
  automationId: string;
  onClose: () => void;
  onSaved: (automation: { id: string }) => void;
}) {
  const { t } = useTranslation();
  const resolveError = useErrorMessage();
  // A refetch that fails is not drawn here: the editor's draft was seeded once.
  const { data: automation } = useSuspenseAutomation(automationId);
  // `automation` follows every refetch and its version with it: sent with this
  // older draft, that version would pass the conflict check and undo the newer save.
  const [opened] = useState(automation);
  const { update, saving, failure } = useAutomationSave(onSaved);

  return (
    <AutomationEditor
      initialDraft={draftOf(opened)}
      initialTask={{ name: opened.name, prompt: opened.revision.prompt }}
      editing
      saving={saving}
      failure={failure ? resolveError(failure, t('automations.editor.saveFailed')) : null}
      onCancel={onClose}
      onSubmit={(draft, task) => {
        const input = toUpdateInput(draft, task, opened.version);
        if (input) update.mutate({ id: opened.id, input });
      }}
    />
  );
}
