import type { SortableSessionItem } from '@oppenheimer/design-system-web';
import type { SessionEntity } from '@oppenheimer/frontend-consumer';
import { useRenameSession } from '@oppenheimer/frontend-consumer/react';
import { notifySuccess } from '@oppenheimer/frontend-web';
import { type ComponentProps, useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Renaming a session in its row: the half-typed name, the field the row draws
 * for it (`field`, undefined while the name is not being typed) and the write.
 * The toast is the hook's own, not `mutate`'s: a renamed row can land anywhere
 * in a long, grouped list, so it says where it went.
 */
export function useRowRename(session: SessionEntity, onWrite: (error: Error | null) => void) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);
  const rename = useRenameSession({
    onSuccess: (renamed) => {
      onWrite(null);
      notifySuccess('sessionRenamed', { name: renamed.name });
    },
    onError: onWrite,
  });

  function commit() {
    const name = draft?.trim();
    if (name && name !== session.name) rename.mutate({ id: session.id, name });
    setDraft(null);
  }

  const field: ComponentProps<typeof SortableSessionItem>['rename'] =
    draft === null
      ? undefined
      : {
          value: draft,
          onValueChange: setDraft,
          onCommit: commit,
          onCancel: () => setDraft(null),
          label: t('sessions.sidebar.renameLabel'),
        };

  return { field, start: () => setDraft(session.name) };
}
