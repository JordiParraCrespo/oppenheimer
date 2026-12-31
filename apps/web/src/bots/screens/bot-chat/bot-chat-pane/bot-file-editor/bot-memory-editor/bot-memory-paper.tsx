import { Button, FileEditorLine, FileEditorLines, useNow } from '@oppenheimer/design-system-web';
import { Plus } from '@oppenheimer/design-system-web/icons';
import { CORE_CONFIG } from '@oppenheimer/frontend-core/config';
import { useLocale } from '@oppenheimer/frontend-web';
import { BOT_MEMORY_TIERS } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';
import type { MemoryRows } from '../../lib/memory-draft';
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
  lines,
}: {
  botId: string;
  botName: string;
  rows: MemoryRows;
  lines: ReturnType<typeof useMemoryLines>;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const now = useNow(CORE_CONFIG.clock.everyMinuteMs);

  return (
    <div className="flex flex-col text-fg">
      <h1 className="m-0 mb-3.5 text-h2 font-semibold">{t('bots.settings.memory.title')}</h1>
      {BOT_MEMORY_TIERS.map((tier) => (
        <section key={tier} aria-label={t(`bots.chat.file.memory.part.${tier}`)}>
          <h2 className="mt-4 mb-2 text-[19px] leading-[1.3] font-semibold tracking-tight">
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
                <FileEditorLine
                  key={row.id}
                  value={row.content}
                  readOnly={row.fact?.isSharedWith(botId)}
                  placeholder={row.fact ? undefined : t('bots.chat.file.memory.placeholder')}
                  aria-label={t('bots.settings.memory.fact')}
                  note={lineNote(row, { botId, botName, now, locale, t })}
                  {...lines.field(row)}
                />
              ))}
            </FileEditorLines>
          )}
        </section>
      ))}
    </div>
  );
}
