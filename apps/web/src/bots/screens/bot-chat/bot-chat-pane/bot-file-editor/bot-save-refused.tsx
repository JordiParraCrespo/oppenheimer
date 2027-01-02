import { Button } from '@oppenheimer/design-system-web';
import { conflictRevision } from '@oppenheimer/frontend-consumer';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import type { OpenFileDraft } from './hooks/use-file-draft';

/** Why a file's save did not go through: somebody else's came first, and Reload shows it, or it failed. */
export function BotSaveRefused({
  draft,
  name,
  fallback,
}: {
  draft: OpenFileDraft;
  name: string;
  fallback: string;
}) {
  const { t } = useTranslation();
  const conflict = conflictRevision(draft.error);
  if (conflict === null) {
    return (
      <ErrorAlert
        error={draft.error}
        fallback={fallback}
        onDismiss={draft.dismissError}
        className="m-3 shrink-0"
      />
    );
  }
  return (
    <ErrorAlert
      message={t('bots.settings.instructions.conflict', { file: name, revision: conflict })}
      action={
        <Button variant="secondary" size="sm" onClick={() => void draft.reload()}>
          {t('bots.settings.instructions.reload')}
        </Button>
      }
      className="m-3 shrink-0"
    />
  );
}
