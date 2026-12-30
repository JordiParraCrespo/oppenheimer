import {
  FileEditorBar,
  FileEditorNote,
  FileEditorPaper,
  IconButton,
  Skeleton,
} from '@oppenheimer/design-system-web';
import { Info, X } from '@oppenheimer/design-system-web/icons';
import { LoadingStatus } from '@oppenheimer/frontend-web';
import type { BotDocumentName } from '@oppenheimer/shared/schemas/bot';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { DOCUMENT_FILE } from '../../../../lib/document-files';

const LINES = [
  'w-1/3 h-6 mb-5',
  'w-full',
  'w-11/12',
  'w-3/5 mb-6',
  'w-2/5 h-5 mb-3',
  'w-3/4',
  'w-1/2',
];

/** A file before its text, or the editor's own code, has arrived: its name, bars for the text, and the way out. */
export function BotFileEditorSkeleton({
  file,
  botName,
  sidebarToggle,
  onClose,
}: {
  file: BotDocumentName;
  botName: string;
  sidebarToggle?: ReactNode;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <LoadingStatus />
      <FileEditorBar>
        {sidebarToggle}
        <span className="flex-1 px-2.5 font-medium text-body xl:pl-12">{DOCUMENT_FILE[file]}</span>
        <IconButton
          variant="quiet"
          aria-label={t('bots.chat.file.close')}
          title={t('bots.chat.file.close')}
          onClick={onClose}
        >
          <X className="size-4.5" />
        </IconButton>
      </FileEditorBar>
      <div className="h-12 shrink-0 border-border-subtle border-b" />
      <FileEditorPaper aria-hidden>
        <FileEditorNote icon={<Info />} title={t('bots.chat.file.about.title')}>
          {t(`bots.chat.file.about.${file}`, { name: botName })}
        </FileEditorNote>
        {LINES.map((line) => (
          <Skeleton key={line} shape="sm" className={`mb-2.5 h-3.5 ${line}`} />
        ))}
      </FileEditorPaper>
    </>
  );
}
