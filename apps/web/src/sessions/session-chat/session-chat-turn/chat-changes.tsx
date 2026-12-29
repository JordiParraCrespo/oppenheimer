import { Button, ChangedFileRow, ChangedFilesCard } from '@oppenheimer/design-system-web';
import { type ChangedFile } from '@oppenheimer/frontend-consumer';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChatFileViewer } from '../../dialogs/chat-file-viewer';
import { shortPaths } from '../../lib/short-paths';

/** The rows a long list shows before "Show N more". */
const ROWS_SHOWN = 4;
/** The longest list drawn whole: folding one or two rows would save nothing. */
const ROWS_WHOLE = ROWS_SHOWN + 2;

/**
 * What a settled turn changed: the files and their line counts, as Codex
 * closes a turn; one file is its row alone, several under a head with the total.
 * A row opens what the turn wrote to its file. A long list shows its first
 * rows and folds the rest.
 */
export function ChatChanges({ files }: { files: ChangedFile[] }) {
  const { t } = useTranslation();
  const [openPath, setOpenPath] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const additions = files.reduce((sum, file) => sum + file.additions, 0);
  const deletions = files.reduce((sum, file) => sum + file.deletions, 0);
  const paths = shortPaths(files.map((file) => file.path));
  const folded = !all && files.length > ROWS_WHOLE;
  const shown = folded ? files.slice(0, ROWS_SHOWN) : files;
  const open = files.find((file) => file.path === openPath);
  return (
    <>
      <ChangedFilesCard
        title={files.length > 1 ? t('sessions.chat.changes', { count: files.length }) : undefined}
        additions={additions}
        deletions={deletions}
      >
        {shown.map((file, index) => (
          <ChangedFileRow
            key={file.path}
            path={paths[index] ?? file.path}
            additions={file.additions}
            deletions={file.deletions}
            onOpen={() => setOpenPath(file.path)}
          />
        ))}
        {folded ? (
          <Button
            variant="ghost"
            size="sm"
            className="m-1.5 self-start text-fg-muted"
            onClick={() => setAll(true)}
          >
            {t('sessions.chat.changesMore', { count: files.length - ROWS_SHOWN })}
          </Button>
        ) : null}
      </ChangedFilesCard>
      {open ? <ChatFileViewer file={open} onClose={() => setOpenPath(null)} /> : null}
    </>
  );
}
