import type { ArtifactSummary } from '@oppenheimer/frontend-consumer';
import {
  useDeleteArtifactInBatch,
  useRefreshArtifacts,
} from '@oppenheimer/frontend-consumer/react';
import { BulkConfirmDialog, notifySuccess } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/**
 * Delete the artifacts picked in the gallery, one delete each, side by side;
 * each leaves the grid at once, and the list is read again once the batch
 * settles rather than after each. When some fail, the dialog
 * stays with them and Delete tries them again (`BulkConfirmDialog`).
 */
export function DeleteArtifactsDialog({
  artifacts,
  onLeft,
  onClose,
}: {
  artifacts: ArtifactSummary[];
  /** The artifacts a delete failed on, to keep picked; empty once all are gone. */
  onLeft: (ids: string[]) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const remove = useDeleteArtifactInBatch();
  const refresh = useRefreshArtifacts();

  return (
    <BulkConfirmDialog
      items={artifacts}
      keyOf={(artifact) => artifact.id}
      run={(artifact) => remove.mutateAsync(artifact.id)}
      title={(count) => t('artifacts.deleteMany.title', { count })}
      description={t('artifacts.deleteMany.description', { count: artifacts.length })}
      confirmLabel={(count) => t('artifacts.deleteMany.confirm', { count })}
      pendingLabel={t('artifacts.page.deleting')}
      partial={(count) => t('artifacts.deleteMany.partial', { count })}
      errorFallback={t('artifacts.page.failed')}
      onDone={([only, ...rest]) =>
        only && rest.length === 0
          ? notifySuccess('artifactDeleted', { name: only.title })
          : notifySuccess('artifactsDeleted', { n: String(rest.length + 1) })
      }
      onLeft={(left) => {
        onLeft(left);
        void refresh();
      }}
      onClose={onClose}
    />
  );
}
