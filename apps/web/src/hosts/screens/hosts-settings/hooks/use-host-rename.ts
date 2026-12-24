import type { HostEntity } from '@oppenheimer/frontend-consumer';
import { useRenameHost } from '@oppenheimer/frontend-consumer/react';
import { useErrorMessage } from '@oppenheimer/frontend-core/react';
import { notifySuccess } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Renaming a host in its row: the menu opens it, a save closes it and says
 * the new name, a refusal keeps it open with why, and Cancel forgets that.
 */
export function useHostRename(host: HostEntity) {
  const { t } = useTranslation();
  const resolveError = useErrorMessage();
  const [renaming, setRenaming] = useState(false);
  const rename = useRenameHost({
    onSuccess: (renamed) => {
      setRenaming(false);
      notifySuccess('hostRenamed', { name: renamed.name });
    },
  });

  return {
    renaming,
    start: () => setRenaming(true),
    save: (name: string) => rename.mutate({ id: host.id, name }),
    cancel: () => {
      rename.reset();
      setRenaming(false);
    },
    pending: rename.isPending,
    error: rename.error
      ? resolveError(rename.error, t('hosts.settings.renameFailed')).message
      : undefined,
  };
}
