import type { EditorView } from '@codemirror/view';
import {
  Button,
  Callout,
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
  documentOverBy,
} from '@oppenheimer/frontend-consumer';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import type { BotDocumentName } from '@oppenheimer/shared/schemas/bot';
import { type ReactNode, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DOCUMENT_FILE } from '../../../../lib/document-files';
import { focusOnMount } from '../../../../lib/focus-on-mount';
import { shortcutLabel } from '../../../../lib/shortcut-label';
import { BotFileMenu } from './bot-file-menu';
import { BotFilePicker } from './bot-file-picker';
import { BotFileRevisions } from './bot-file-revisions';
import { BotRevisionPaper } from './bot-revision-paper';
import { useFileDraft } from './hooks/use-file-draft';
import { styleCommand } from './lib/markdown-commands';
import type { TextStyle } from './lib/text-styles';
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
  const over = documentOverBy(draft.content);
  const menu = useRef<HTMLButtonElement>(null);
  const fullLabel = t(full ? 'bots.chat.file.showChat' : 'bots.chat.file.hideChat');
  const closeLabel = t('bots.chat.file.close');
  const save = () => {
    if (over === 0) draft.save();
  };
  const style = (picked: TextStyle) => {
    if (!view) return;
    styleCommand(picked)(view);
    view.focus();
  };
  // An edit like any other, so undo brings the text back.
  const giveUp = (editor: EditorView) => {
    if (conflict !== null) return void draft.reload();
    editor.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: draft.saved },
      userEvent: 'delete.discard',
    });
    draft.dismissError();
  };
  const canDiscard = draft.dirty && !draft.saving;
  const discard = view && canDiscard ? () => giveUp(view) : undefined;
  const backToFile = () => {
    setReading(null);
    // What was pressed is gone with the revision.
    menu.current?.focus();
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
          title={shortcutLabel('S')}
          onClick={save}
        >
          {t('bots.chat.file.save')}
        </Button>
        <BotFileMenu trigger={menu} onDiscard={discard}>
          <BotFileRevisions
            botId={botId}
            botName={botName}
            file={document.name}
            onPick={setReading}
          />
        </BotFileMenu>
        <IconButton
          variant="quiet"
          aria-label={closeLabel}
          title={closeLabel}
          onClick={onClose}
          // The file opens from a cover or a row that is hidden with it: the focus moves here.
          ref={focusOnMount}
        >
          <X className="size-4.5" />
        </IconButton>
      </FileEditorBar>
      <MarkdownToolbar disabled={!view} onStyle={style} />
      {conflict !== null ? (
        <ErrorAlert
          message={t('bots.settings.instructions.conflict', { file, revision: conflict })}
          action={
            <Button variant="secondary" size="sm" onClick={() => void draft.reload()}>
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
            onView={setView}
          />
        </FileEditorPaper>
      )}
    </>
  );
}
