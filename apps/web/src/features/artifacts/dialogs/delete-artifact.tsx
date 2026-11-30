import type { ArtifactSummary } from '@oppenheimer/frontend-consumer';
import { useDeleteArtifact } from '@oppenheimer/frontend-consumer/react';
import { ConfirmDialog, notifySuccess } from '@oppenheimer/frontend-web';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

/** Delete an artifact from its page: it cannot be brought back, so it asks first, then goes back to the gallery. */
export function DeleteArtifactDialog({
  artifact,
  onClose,
}: {
  artifact: Pick<ArtifactSummary, 'id' | 'title'>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const remove = useDeleteArtifact({
    onSuccess: () => {
      notifySuccess('artifactDeleted', { name: artifact.title });
      void navigate({ to: '/artifacts' });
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
