import { FileEditorBar, IconButton } from '@oppenheimer/design-system-web';
import { X } from '@oppenheimer/design-system-web/icons';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BOT_FILE_NAME, type BotFile } from '../../../lib/document-files';

/** The bar of a file that is not open yet, or could not be: its name and the way out. */
export function BotFileBar({
  file,
  sidebarToggle,
  onClose,
  children,
}: {
  file: BotFile;
  sidebarToggle?: ReactNode;
  onClose: () => void;
  /** What stands before the way out. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <FileEditorBar>
      {sidebarToggle}
      <span className="flex-1 px-2.5 font-medium text-body xl:pl-12">{BOT_FILE_NAME[file]}</span>
      {children}
      <IconButton
        variant="quiet"
        aria-label={t('bots.chat.file.close')}
        title={t('bots.chat.file.close')}
        onClick={onClose}
      >
        <X className="size-4.5" />
      </IconButton>
    </FileEditorBar>
  );
}
