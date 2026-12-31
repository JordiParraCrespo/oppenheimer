import { DropdownMenuGroup, DropdownMenuLabel, Skeleton } from '@oppenheimer/design-system-web';
import {
  type BotDocumentEntity,
  type BotDocumentRevisionEntity,
  documentOverBy,
} from '@oppenheimer/frontend-consumer';
import { QueryState } from '@oppenheimer/frontend-web';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DOCUMENT_FILE } from '../../../../lib/document-files';
import type { BotFilePane } from './bot-file-head';
import { BotFileRevisions } from './bot-file-revisions';
import { BotRevisionPaper } from './bot-revision-paper';
import { BotTextFile } from './bot-text-file';
import { useDocumentDraft } from './hooks/use-document-draft';

/** One of the bot's two documents, open: its text, or an earlier revision of it picked in its menu. */
export function BotFileBody({
  botId,
  botName,
  document,
  ...pane
}: BotFilePane & {
  botId: string;
  botName: string;
  document: BotDocumentEntity;
}) {
  const { t } = useTranslation();
  const [reading, setReading] = useState<BotDocumentRevisionEntity | null>(null);
  const draft = useDocumentDraft(botId, document);
  const file = DOCUMENT_FILE[document.name];
  const over = documentOverBy(draft.content);
  const menu = useRef<HTMLButtonElement>(null);
  const backToFile = () => {
    setReading(null);
    // What was pressed is gone with the revision.
    menu.current?.focus();
  };

  return (
    <BotTextFile
      botId={botId}
      file={document.name}
      name={file}
      about={t(`bots.chat.file.about.${document.name}`, { name: botName })}
      placeholder={t('bots.settings.instructions.placeholder', { file })}
      draft={draft}
      savedState={t('bots.settings.instructions.saved', { revision: draft.revision })}
      saveFailed={t('bots.settings.instructions.saveFailed')}
      canSave={draft.dirty && over === 0}
      onSave={() => {
        if (over === 0) draft.save();
      }}
      problem={over > 0 ? t('bots.chat.file.tooLong', { count: over }) : null}
      menuTrigger={menu}
      menu={
        <>
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t('bots.chat.file.revisions')}</DropdownMenuLabel>
          </DropdownMenuGroup>
          <QueryState>
            <QueryState.Pending>
              <Skeleton shape="sm" className="m-2.5 h-3 w-40" />
            </QueryState.Pending>
            <QueryState.Error fallback={t('bots.settings.instructions.historyFailed')} />
            <QueryState.Data>
              <BotFileRevisions
                botId={botId}
                botName={botName}
                file={document.name}
                onPick={setReading}
              />
            </QueryState.Data>
          </QueryState>
        </>
      }
      paper={
        reading ? (
          <BotRevisionPaper
            key={reading.id}
            botId={botId}
            botName={botName}
            revision={reading}
            dirty={draft.dirty}
            onBack={backToFile}
          />
        ) : undefined
      }
      pane={pane}
    />
  );
}
