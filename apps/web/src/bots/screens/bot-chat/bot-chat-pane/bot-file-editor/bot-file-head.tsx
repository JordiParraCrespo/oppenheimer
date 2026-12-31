import { Button, FileEditorBar, FileEditorState, IconButton } from '@oppenheimer/design-system-web';
import { PanelLeft, X } from '@oppenheimer/design-system-web/icons';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { OpenFile } from '../../../../lib/document-files';
import { focusOnMount } from '../../../../lib/focus-on-mount';
import { shortcutLabel } from '../../../../lib/shortcut-label';
import { BotFilePicker } from './bot-file-picker';

/** What an open file's bar needs to know of the pane it is in. */
export interface BotFilePane {
  sidebarToggle?: ReactNode;
  /** The file has the chat's room too. */
  full: boolean;
  onFullChange: (full: boolean) => void;
  onFileChange: (file: OpenFile) => void;
  onClose: () => void;
}

/** An open file's bar: its name, which opens the others, whether it is saved, Save, its menu and the way out. */
export function BotFileHead({
  botId,
  file,
  pane: { sidebarToggle, full, onFullChange, onFileChange, onClose },
  state,
  canSave,
  saving,
  onSave,
  children,
}: {
  botId: string;
  file: OpenFile;
  pane: BotFilePane;
  /** Whether it is saved, in words. */
  state: string;
  canSave: boolean;
  saving: boolean;
  onSave: () => void;
  /** The file's menu. */
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const fullLabel = t(full ? 'bots.chat.file.showChat' : 'bots.chat.file.hideChat');
  const closeLabel = t('bots.chat.file.close');

  return (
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
      <BotFilePicker botId={botId} file={file} onFileChange={onFileChange} />
      <FileEditorState>{state}</FileEditorState>
      <Button
        disabled={!canSave}
        pending={saving}
        pendingLabel={t('bots.settings.instructions.saving')}
        title={shortcutLabel('S')}
        onClick={onSave}
      >
        {t('bots.chat.file.save')}
      </Button>
      {children}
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
  );
}
