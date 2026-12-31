import { Button, FileEditorNote, FileEditorPaper, Skeleton } from '@oppenheimer/design-system-web';
import { Info } from '@oppenheimer/design-system-web/icons';
import { LoadingStatus } from '@oppenheimer/frontend-web';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { isSkillFile, type OpenFile } from '../../../../lib/document-files';
import { BotFileBar } from '../bot-file-bar';
import { BotMemoryEditorSkeleton } from './bot-memory-editor/bot-memory-editor-skeleton';
import { BotMemoryToolbar } from './bot-memory-toolbar';
import { MarkdownToolbar } from './markdown-toolbar';

const LINES = [
  'w-1/3 h-6 mb-5',
  'w-full',
  'w-11/12',
  'w-3/5 mb-6',
  'w-2/5 h-5 mb-3',
  'w-3/4',
  'w-1/2',
];

/** A file before its text, or the editor's own code, has arrived: everything that is known, and bars for the text. */
export function BotFileEditorSkeleton({
  botId,
  file,
  botName,
  sidebarToggle,
  onClose,
}: {
  botId: string;
  file: OpenFile;
  botName: string;
  sidebarToggle?: ReactNode;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div aria-busy className="flex min-h-0 flex-1 flex-col">
      <LoadingStatus />
      <BotFileBar botId={botId} file={file} sidebarToggle={sidebarToggle} onClose={onClose}>
        <Button disabled>{t('bots.chat.file.save')}</Button>
      </BotFileBar>
      {file === 'memory' ? <BotMemoryToolbar /> : <MarkdownToolbar disabled />}
      <FileEditorPaper>
        <FileEditorNote icon={<Info aria-hidden />} title={t('bots.chat.file.about.title')}>
          {t(`bots.chat.file.about.${isSkillFile(file) ? 'skill' : file}`, { name: botName })}
        </FileEditorNote>
        {file === 'memory' ? (
          <BotMemoryEditorSkeleton />
        ) : (
          LINES.map((line) => <Skeleton key={line} shape="sm" className={`mb-2.5 h-3.5 ${line}`} />)
        )}
      </FileEditorPaper>
    </div>
  );
}
