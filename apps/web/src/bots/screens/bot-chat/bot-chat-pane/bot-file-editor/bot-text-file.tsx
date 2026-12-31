import type { EditorView } from '@codemirror/view';
import { Button, Callout, FileEditorNote, FileEditorPaper } from '@oppenheimer/design-system-web';
import { Info } from '@oppenheimer/design-system-web/icons';
import { conflictRevision } from '@oppenheimer/frontend-consumer';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { type ReactNode, type Ref, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OpenFile } from '../../../../lib/document-files';
import { BotFileHead, type BotFilePane } from './bot-file-head';
import { BotFileMenu } from './bot-file-menu';
import type { useFileDraft } from './hooks/use-file-draft';
import { styleCommand } from './lib/markdown-commands';
import type { TextStyle } from './lib/text-styles';
import { MarkdownPaper } from './markdown-paper';
import { MarkdownToolbar } from './markdown-toolbar';

/**
 * A file that is a text: the bar with its name, whether it is saved, Save, its
 * menu and the way out; the text styles; and the paper. A save somebody else's
 * came before is refused and says so, and what was typed stays.
 */
export function BotTextFile({
  botId,
  file,
  name,
  about,
  placeholder,
  draft,
  savedState,
  saveFailed,
  canSave,
  onSave,
  problem,
  notice,
  menu,
  menuTrigger,
  paper,
  pane,
}: {
  botId: string;
  file: OpenFile;
  name: string;
  /** What the file is for, over its text and no part of it. */
  about: string;
  placeholder: string;
  draft: ReturnType<typeof useFileDraft>;
  /** The bar's words while nothing is typed. */
  savedState: string;
  saveFailed: string;
  canSave: boolean;
  onSave: () => void;
  /** Why the text cannot be saved as it is. */
  problem?: string | null;
  /** What else there is to say over the paper. */
  notice?: ReactNode;
  /** The file's own items in its menu. */
  menu?: ReactNode;
  menuTrigger?: Ref<HTMLButtonElement>;
  /** Stands in the text's place. */
  paper?: ReactNode;
  pane: BotFilePane;
}) {
  const { t } = useTranslation();
  const [view, setView] = useState<EditorView | null>(null);
  const conflict = conflictRevision(draft.error);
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

  return (
    <>
      <BotFileHead
        botId={botId}
        file={file}
        pane={pane}
        state={draft.dirty ? t('bots.settings.instructions.unsaved') : savedState}
        canSave={canSave}
        saving={draft.saving}
        onSave={onSave}
      >
        <BotFileMenu
          trigger={menuTrigger}
          onDiscard={view && canDiscard ? () => giveUp(view) : undefined}
        >
          {menu}
        </BotFileMenu>
      </BotFileHead>
      <MarkdownToolbar disabled={!view} onStyle={style} />
      {conflict !== null ? (
        <ErrorAlert
          message={t('bots.settings.instructions.conflict', { file: name, revision: conflict })}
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
          fallback={saveFailed}
          onDismiss={draft.dismissError}
          className="m-3 shrink-0"
        />
      )}
      {problem ? (
        <Callout tone="danger" role="alert" className="m-3 shrink-0">
          {problem}
        </Callout>
      ) : null}
      {notice}
      {paper ?? (
        <FileEditorPaper>
          <FileEditorNote icon={<Info aria-hidden />} title={t('bots.chat.file.about.title')}>
            {about}
          </FileEditorNote>
          <MarkdownPaper
            key={draft.opened}
            content={draft.content}
            windowsLines={draft.saved.includes('\r\n')}
            label={name}
            placeholder={placeholder}
            readOnly={false}
            onChange={draft.write}
            onSave={onSave}
            onView={setView}
          />
        </FileEditorPaper>
      )}
    </>
  );
}
