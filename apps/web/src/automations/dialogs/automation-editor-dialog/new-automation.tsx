import { Button } from '@oppenheimer/design-system-web';
import { automationCreateInput, emptyAutomationDraft } from '@oppenheimer/frontend-consumer';
import { useProject, useSuspenseNewAutomation } from '@oppenheimer/frontend-consumer/react';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import { ErrorAlert, LoadingStatus } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AutomationEditor } from './automation-editor';
import { useAutomationSave } from './hooks/use-automation-save';

/**
 * New automation, in `AutomationEditorDialog`'s `QueryState.Data`: the
 * projects and hosts read under Suspense prefill the draft once (on
 * `projectId` when the opener named one, read by its id when the walk of every
 * project stops before it, waited for, and said with Retry when it fails),
 * then the editor owns it. The draft is seeded once, so a later read changes
 * nothing the editor shows.
 */
export function NewAutomation({
  projectId,
  onClose,
  onSaved,
}: {
  projectId?: string;
  onClose: () => void;
  onSaved: (automation: { id: string }) => void;
}) {
  const { t } = useTranslation();
  const resolveError = useErrorMessage();
  // A refetch that fails is not drawn here: the editor's draft was seeded once.
  const { projects, hosts } = useSuspenseNewAutomation();
  const { create, saving, failure } = useAutomationSave(onSaved);
  const past = projectId !== undefined && !projects.some((row) => row.id === projectId);
  const opener = useProject(past ? projectId : undefined);
  if (past && opener.data === undefined) {
    if (opener.isError)
      return (
        <ErrorAlert
          error={opener.error}
          fallback={t('automations.editor.loadFailed')}
          action={
            <Button variant="ghost" size="sm" onClick={() => void opener.refetch()}>
              {t('common.retry')}
            </Button>
          }
        />
      );
    return <LoadingStatus />;
  }

  return (
    <AutomationEditor
      initialDraft={emptyAutomationDraft(
        opener.data ? [...projects, opener.data] : projects,
        hosts,
        projectId,
      )}
      initialTask={{ name: '', prompt: '' }}
      editing={false}
      saving={saving}
      failure={failure ? resolveError(failure, t('automations.editor.saveFailed')) : null}
      onCancel={onClose}
      onSubmit={(draft, task) => {
        const input = automationCreateInput(draft, task);
        if (input) create.mutate(input);
      }}
    />
  );
}
