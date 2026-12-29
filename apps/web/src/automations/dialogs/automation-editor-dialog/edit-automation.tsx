import { automationDraftOf, automationUpdateInput } from '@oppenheimer/frontend-consumer';
import { useSuspenseAutomation } from '@oppenheimer/frontend-consumer/react';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AutomationEditor } from './automation-editor';
import { useAutomationSave } from './hooks/use-automation-save';

/**
 * Edit automation, in `AutomationEditorDialog`'s `QueryState.Data`: the
 * automation read under Suspense seeds the draft once, then the editor owns
 * it. The save names the version that draft was made from, so one over
 * somebody else's is refused, and the editor stays open saying so.
 */
export function EditAutomation({
  automationId,
  pending,
  onClose,
  onSaved,
}: {
  automationId: string;
  /** Drawn while a copy read earlier is being read again, before the editor opens. */
  pending: ReactNode;
  onClose: () => void;
  onSaved: (automation: { id: string }) => void;
}) {
  const { t } = useTranslation();
  const resolveError = useErrorMessage();
  // A refetch that fails is not drawn here: the editor's draft was seeded once.
  const { data: automation, isFetching } = useSuspenseAutomation(automationId);
  // `automation` follows every refetch and its version with it: sent with this
  // older draft, that version would pass the conflict check and undo the newer save.
  // Nor is it made from a copy already being read again, whose save would be refused.
  const [opened, setOpened] = useState(isFetching ? null : automation);
  const { update, saving, failure } = useAutomationSave(onSaved);

  if (!opened) {
    if (!isFetching) setOpened(automation);
    return pending;
  }

  return (
    <AutomationEditor
      initialDraft={automationDraftOf(opened)}
      initialTask={{ name: opened.name, prompt: opened.revision.prompt }}
      editing
      saving={saving}
      failure={failure ? resolveError(failure, t('automations.editor.saveFailed')) : null}
      onCancel={onClose}
      onSubmit={(draft, task) => {
        const input = automationUpdateInput(draft, task, opened.version);
        if (input) update.mutate({ id: opened.id, input });
      }}
    />
  );
}
