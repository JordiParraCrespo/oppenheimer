import {
  Callout,
  DropdownMenuGroup,
  DropdownMenuLabel,
  FileEditorNote,
  FileEditorPaper,
  Skeleton,
} from '@oppenheimer/design-system-web';
import { Info } from '@oppenheimer/design-system-web/icons';
import {
  type BotDocumentEntity,
  type BotDocumentRevisionEntity,
  documentOverBy,
} from '@oppenheimer/frontend-consumer';
import { QueryState } from '@oppenheimer/frontend-web';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DOCUMENT_FILE } from '../../../../lib/document-files';
import { BotFileHead, type BotFilePane } from './bot-file-head';
import { BotFileMenu } from './bot-file-menu';
import { BotFileRevisions } from './bot-file-revisions';
import { BotRevisionPaper } from './bot-revision-paper';
import { BotSaveRefused } from './bot-save-refused';
import { useDocumentDraft } from './hooks/use-document-draft';
import { useTextView } from './hooks/use-text-view';
import { MarkdownPaper } from './markdown-paper';
import { MarkdownToolbar } from './markdown-toolbar';

/**
 * One of the bot's two documents, open: the bar with its name, whether it is
 * saved, Save, its menu and the way out; the text styles; and the paper, with
 * the file or an earlier revision of it.
 */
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
  const text = useTextView(draft);
  const file = DOCUMENT_FILE[document.name];
  const over = documentOverBy(draft.content);
  const menu = useRef<HTMLButtonElement>(null);
  const backToFile = () => {
    setReading(null);
    // What was pressed is gone with the revision.
    menu.current?.focus();
  };

  const save = () => {
    if (over === 0) draft.save();
  };

  return (
    <>
      <BotFileHead
        botId={botId}
        file={document.name}
        pane={pane}
        state={
          draft.dirty
            ? t('bots.settings.instructions.unsaved')
            : t('bots.settings.instructions.saved', { revision: draft.revision })
        }
        canSave={draft.dirty && over === 0}
        saving={draft.saving}
        onSave={save}
      >
        <BotFileMenu trigger={menu} onDiscard={text.discard}>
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
        </BotFileMenu>
      </BotFileHead>
      <MarkdownToolbar disabled={!text.ready} onStyle={text.style} />
      <BotSaveRefused
        draft={draft}
        name={file}
        fallback={t('bots.settings.instructions.saveFailed')}
      />
      {over > 0 ? (
        <Callout tone="danger" role="alert" className="m-3 shrink-0">
          {t('bots.chat.file.tooLong', { count: over })}
        </Callout>
      ) : null}
      {reading ? (
        <BotRevisionPaper
          key={reading.id}
          botId={botId}
          botName={botName}
          revision={reading}
          dirty={draft.dirty}
          onBack={backToFile}
        />
      ) : (
        <FileEditorPaper>
          <FileEditorNote icon={<Info aria-hidden />} title={t('bots.chat.file.about.title')}>
            {t(`bots.chat.file.about.${document.name}`, { name: botName })}
          </FileEditorNote>
          <MarkdownPaper
            key={draft.opened}
            content={draft.content}
            windowsLines={draft.saved.includes('\r\n')}
            label={file}
            placeholder={t('bots.settings.instructions.placeholder', { file })}
            readOnly={false}
            onChange={draft.write}
            onSave={save}
            onView={text.setView}
          />
        </FileEditorPaper>
      )}
    </>
  );
}
