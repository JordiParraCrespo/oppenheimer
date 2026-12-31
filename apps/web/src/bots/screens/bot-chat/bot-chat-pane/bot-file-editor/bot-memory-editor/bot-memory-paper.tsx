import { Button, FileEditorLines, useNow } from '@oppenheimer/design-system-web';
import { Plus } from '@oppenheimer/design-system-web/icons';
import { factOverBy } from '@oppenheimer/frontend-consumer';
import { CORE_CONFIG } from '@oppenheimer/frontend-core/config';
import { useLocale } from '@oppenheimer/frontend-web';
import { BOT_MEMORY_TIERS } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';
import type { MemoryRows } from '../../lib/memory-draft';
import { DOCUMENT_HEADING, DOCUMENT_TITLE } from '../lib/document-headings';
import { BotMemoryLine } from './bot-memory-line';
import type { useMemoryLines } from './hooks/use-memory-lines';
import { lineNote } from './lib/line-note';

/**
 * The memory as a document: its heading, then the two parts, a fact a line
 * with who wrote it and when under it. A fact another of the person's bots
 * keeps is read here and changed there.
 */
export function BotMemoryPaper({
  botId,
  botName,
  rows,
  outdated,
  lines,
}: {
  botId: string;
  botName: string;
  rows: MemoryRows;
  /** After a refused save, the lines whose facts read differently now or are gone. */
  outdated: readonly string[];
  lines: ReturnType<typeof useMemoryLines>;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const now = useNow(CORE_CONFIG.clock.everyMinuteMs);
  const tabStop = lines.at ?? [...rows.profile, ...rows.log][0]?.id;

  return (
    <div className="flex flex-col text-fg">
      <h1 className={`m-0 mb-3.5 ${DOCUMENT_TITLE}`}>{t('bots.settings.memory.title')}</h1>
      {BOT_MEMORY_TIERS.map((tier) => (
        <section key={tier} aria-label={t(`bots.chat.file.memory.part.${tier}`)}>
          <h2 className={`mt-4 mb-2 ${DOCUMENT_HEADING}`}>
            {t(`bots.chat.file.memory.part.${tier}`)}
          </h2>
          {rows[tier].length === 0 ? (
            <Button variant="ghost" className="-ml-2.5" onClick={() => lines.add(tier)}>
              <Plus />
              {t('bots.chat.file.memory.add')}
            </Button>
          ) : (
            <FileEditorLines>
              {rows[tier].map((row) => (
                <BotMemoryLine
                  key={row.id}
                  id={row.id}
                  value={row.content}
                  readOnly={row.fact?.isSharedWith(botId)}
                  placeholder={row.stored ? undefined : t('bots.chat.file.memory.placeholder')}
                  aria-invalid={(row.touched && factOverBy(row.content) > 0) || undefined}
                  note={lineNote(row, { botId, botName, now, locale, t, outdated })}
                  tabStop={row.id === tabStop}
                  on={lines.on}
                />
              ))}
            </FileEditorLines>
          )}
        </section>
      ))}
    </div>
  );
}
