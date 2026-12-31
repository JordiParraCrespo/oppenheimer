import { Button, FileEditor } from '@oppenheimer/design-system-web';
import { ErrorAlert, QueryState } from '@oppenheimer/frontend-web';
import { type ComponentProps, lazy } from 'react';
import { useTranslation } from 'react-i18next';
import { BotFileBar } from './bot-file-bar';
import type { BotFileEditor as Editor } from './bot-file-editor/bot-file-editor';
import { BotFileEditorSkeleton } from './bot-file-editor/bot-file-editor-skeleton';
import { useFileName } from './hooks/use-file-name';

/** Loads when a file is first opened: the editor's own code is not part of a chat. */
const BotFileEditor = lazy(() =>
  import('./bot-file-editor/bot-file-editor').then((module) => ({ default: module.BotFileEditor })),
);

/** One of the bot's files beside its chat. Its bar, with the way out, is there while it loads and when that fails. */
export function BotFileBeside(props: ComponentProps<typeof Editor>) {
  const { t } = useTranslation();
  const { botId, file, botName, sidebarToggle, onClose } = props;
  const name = useFileName(botId, file);
  return (
    <FileEditor aria-label={name}>
      <QueryState>
        <QueryState.Pending>
          <BotFileEditorSkeleton
            botId={botId}
            file={file}
            botName={botName}
            sidebarToggle={sidebarToggle}
            onClose={onClose}
          />
        </QueryState.Pending>
        <QueryState.Error>
          {(error, retry) => (
            <>
              <BotFileBar
                botId={botId}
                file={file}
                sidebarToggle={sidebarToggle}
                onClose={onClose}
              />
              <ErrorAlert
                error={error}
                fallback={t('bots.chat.file.loadFailed')}
                action={
                  <Button variant="secondary" size="sm" onClick={retry}>
                    {t('common.retry')}
                  </Button>
                }
                className="m-3 shrink-0"
              />
            </>
          )}
        </QueryState.Error>
        <QueryState.Data>
          <BotFileEditor {...props} />
        </QueryState.Data>
      </QueryState>
    </FileEditor>
  );
}
