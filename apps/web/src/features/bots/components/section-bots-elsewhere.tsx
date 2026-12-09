import { BotItem, BotList } from '@oppenheimer/design-system-web';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';

/**
 * The bots a section's search found that are not placed in the section,
 * under "Add to <section>" (`where`): a click on one places it there
 * (`onPlace`), and one whose placement is in flight (`saving`) holds still.
 * Props only: the list above reads the bots and owns the write.
 */
export function SectionBotsElsewhere({
  bots,
  where,
  saving,
  onPlace,
}: {
  bots: readonly BotEntity[];
  where: string;
  saving: ReadonlyMap<string, unknown>;
  onPlace: (bot: BotEntity) => void;
}) {
  const { t } = useTranslation();
  const label = t('bots.section.addHere', { section: where });

  return (
    <section aria-label={label}>
      <p className="mx-3 mt-2 mb-1 px-1.75 text-xs text-fg-subtle">{label}</p>
      <BotList className="mx-3">
        {bots.map((bot) => (
          <BotItem
            key={bot.id}
            name={bot.name}
            initials={bot.initials}
            face={bot.face}
            className="text-fg-muted"
            // A row shell, so the row stays the button that adds it.
            rowProps={{}}
            aria-label={t('bots.section.addBot', { name: bot.name, section: where })}
            disabled={saving.has(bot.id)}
            aria-busy={saving.has(bot.id) || undefined}
            onClick={() => onPlace(bot)}
          />
        ))}
      </BotList>
    </section>
  );
}
