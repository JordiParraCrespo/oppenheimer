import { FileEditorBar, IconButton } from '@oppenheimer/design-system-web';
import { X } from '@oppenheimer/design-system-web/icons';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { OpenFile } from '../../../lib/document-files';
import { useFileName } from './hooks/use-file-name';

/** The bar of a file that is not open yet, or could not be: its name and the way out. */
export function BotFileBar({
  botId,
  file,
  sidebarToggle,
  onClose,
  children,
}: {
  botId: string;
  file: OpenFile;
  sidebarToggle?: ReactNode;
  onClose: () => void;
  /** What stands before the way out. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const name = useFileName(botId, file);
  return (
    <FileEditorBar>
      {sidebarToggle}
      <span className="min-w-0 flex-1 truncate px-2.5 font-medium text-body xl:pl-12">{name}</span>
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
