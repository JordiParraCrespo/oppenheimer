import type { EditorView } from '@codemirror/view';
import {
  Button,
  FileEditorBar,
  FileEditorNote,
  FileEditorPaper,
  FileEditorState,
  IconButton,
} from '@oppenheimer/design-system-web';
import { Info, PanelLeft, X } from '@oppenheimer/design-system-web/icons';
import {
  type BotDocumentEntity,
  type BotDocumentRevisionEntity,
  documentConflictRevision,
} from '@oppenheimer/frontend-consumer';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { BOT_DOCUMENT_MAX, type BotDocumentName } from '@oppenheimer/shared/schemas/bot';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DOCUMENT_FILE } from '../../../../lib/document-files';
import { focusOnMount } from '../../../../lib/focus-on-mount';
import { BotFileMenu } from './bot-file-menu';
import { BotFilePicker } from './bot-file-picker';
import { BotRevisionPaper } from './bot-revision-paper';
import { useFileDraft } from './hooks/use-file-draft';
import { MarkdownPaper } from './markdown-paper';
import { MarkdownToolbar } from './markdown-toolbar';

/**
 * One open file: the bar with its name, whether it is saved, Save, its menu
 * and the way out; the text styles; and the paper, with the file or an earlier
 * revision of it. A save somebody else's came before is refused and says so,
 * and what was typed stays.
 */
export function BotFileBody({
  botId,
  botName,
  document,
  sidebarToggle,
  full,
  onFullChange,
  onFileChange,
  onClose,
}: {
  botId: string;
  botName: string;
  document: BotDocumentEntity;
  sidebarToggle?: ReactNode;
  /** The file has the chat's room too. */
  full: boolean;
  onFullChange: (full: boolean) => void;
  onFileChange: (file: BotDocumentName) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [view, setView] = useState<EditorView | null>(null);
  const [reading, setReading] = useState<BotDocumentRevisionEntity | null>(null);
  const draft = useFileDraft(botId, document);
  const file = DOCUMENT_FILE[document.name];
  const conflict = documentConflictRevision(draft.error);
  const over = draft.content.length - BOT_DOCUMENT_MAX;
  const fullLabel = t(full ? 'bots.chat.file.showChat' : 'bots.chat.file.hideChat');
  const closeLabel = t('bots.chat.file.close');
  const save = () => {
    if (over <= 0) draft.save();
  };

  return (
    <>
      <FileEditorBar>
        {sidebarToggle}
        <IconButton
          variant="quiet"
          className="max-xl:hidden"
          aria-label={fullLabel}
          title={fullLabel}
          aria-pressed={full}
          onClick={() => onFullChange(!full)}
        >
          <PanelLeft className="size-4.5" />
        </IconButton>
        <BotFilePicker file={document.name} onFileChange={onFileChange} />
        <FileEditorState>
          {draft.dirty
            ? t('bots.settings.instructions.unsaved')
            : t('bots.settings.instructions.saved', { revision: draft.revision })}
        </FileEditorState>
        <Button
          disabled={!draft.dirty || over > 0}
          pending={draft.saving}
          pendingLabel={t('bots.settings.instructions.saving')}
          onClick={save}
        >
          {t('bots.chat.file.save')}
        </Button>
        <BotFileMenu
          botId={botId}
          botName={botName}
          file={document.name}
          dirty={draft.dirty}
          onDiscard={draft.discard}
          onPick={setReading}
        />
        <IconButton
          variant="quiet"
          aria-label={closeLabel}
          title={closeLabel}
          onClick={onClose}
          // The file opens from a row that is hidden with it: the focus moves here.
          ref={focusOnMount}
        >
          <X className="size-4.5" />
        </IconButton>
      </FileEditorBar>
      <MarkdownToolbar view={view} disabled={reading !== null} />
      {conflict !== null ? (
        <ErrorAlert
          message={t('bots.settings.instructions.conflict', { file, revision: conflict })}
          action={
            <Button variant="secondary" size="sm" onClick={draft.reload}>
              {t('bots.settings.instructions.reload')}
            </Button>
          }
          className="m-3 shrink-0"
        />
      ) : (
        <ErrorAlert
          error={draft.error}
          fallback={t('bots.settings.instructions.saveFailed')}
          onDismiss={draft.dismissError}
          className="m-3 shrink-0"
        />
      )}
      <ErrorAlert
        message={over > 0 ? t('bots.chat.file.tooLong', { count: over }) : null}
        className="m-3 shrink-0"
      />
      {reading ? (
        <BotRevisionPaper
          key={reading.id}
          botId={botId}
          botName={botName}
          revision={reading}
          dirty={draft.dirty}
          onBack={() => setReading(null)}
        />
      ) : (
        <FileEditorPaper>
          <FileEditorNote icon={<Info aria-hidden />} title={t('bots.chat.file.about.title')}>
            {t(`bots.chat.file.about.${document.name}`, { name: botName })}
          </FileEditorNote>
          <MarkdownPaper
            key={draft.opened}
            content={draft.content}
            label={file}
            placeholder={t('bots.settings.instructions.placeholder', { file })}
            readOnly={false}
            onChange={draft.write}
            onSave={save}
            onView={setView}
          />
        </FileEditorPaper>
      )}
    </>
  );
}
