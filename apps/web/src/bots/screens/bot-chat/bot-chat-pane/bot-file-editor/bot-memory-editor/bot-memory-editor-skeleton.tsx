import { FileEditorLineSkeleton, FileEditorLines } from '@oppenheimer/design-system-web';
import { BOT_MEMORY_TIERS } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';
import { DOCUMENT_HEADING, DOCUMENT_TITLE } from '../lib/document-headings';

const LINES = ['w-4/5', 'w-3/5', 'w-11/12'];

/** The memory's document before its facts are read: its headings, and lines in place of the facts. */
export function BotMemoryEditorSkeleton() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col text-fg">
      <h1 className={`m-0 mb-3.5 ${DOCUMENT_TITLE}`}>{t('bots.settings.memory.title')}</h1>
      {BOT_MEMORY_TIERS.map((tier) => (
        <section key={tier}>
          <h2 className={`mt-4 mb-2 ${DOCUMENT_HEADING}`}>
            {t(`bots.chat.file.memory.part.${tier}`)}
          </h2>
          <FileEditorLines>
            {LINES.map((width) => (
              <FileEditorLineSkeleton key={width} className={width} />
            ))}
          </FileEditorLines>
        </section>
      ))}
    </div>
  );
}
