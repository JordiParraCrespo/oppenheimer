import type { ArtifactSummary } from '@oppenheimer/frontend-consumer';
import { useDeleteArtifact } from '@oppenheimer/frontend-consumer/react';
import { ConfirmDialog, notifySuccess } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/**
 * Delete one artifact, from its page or its card: it cannot be brought back,
 * so it asks first. Once it is gone the dialog closes and `onDeleted` runs:
 * the page goes back to the gallery; on the gallery the card leaves on its own.
 */
export function DeleteArtifactDialog({
  artifact,
  onDeleted,
  onClose,
}: {
  artifact: Pick<ArtifactSummary, 'id' | 'title'>;
  onDeleted?: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const remove = useDeleteArtifact({
    onSuccess: () => {
      notifySuccess('artifactDeleted', { name: artifact.title });
      onDeleted?.();
      onClose();
    },
  });

  return (
    <ConfirmDialog
      title={t('artifacts.page.deleteTitle', { title: artifact.title })}
      description={t('artifacts.page.deleteBody')}
      confirmLabel={t('artifacts.page.deleteConfirm')}
      pendingLabel={t('artifacts.page.deleting')}
      pending={remove.isPending}
      error={remove.error}
      errorFallback={t('artifacts.page.failed')}
      onClose={onClose}
      onConfirm={() => remove.mutate(artifact.id)}
    />
  );
}
