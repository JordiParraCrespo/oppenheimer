import { BotItem, BotList, IconButton } from '@oppenheimer/design-system-web';
import { Plus } from '@oppenheimer/design-system-web/icons';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';

/**
 * The bots a section's search found that are not placed in the section
 * (`where`), faded under the ones that are. A hover brings one up with a
 * plus; a click on the row or the plus places it there (`onPlace`), and one
 * whose placement is in flight (`saving`) holds still. Props only: the list
 * above reads the bots and owns the write.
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

  return (
    <BotList className="mx-3">
      {bots.map((bot) => {
        const label = t('bots.section.addBot', { name: bot.name, section: where });
        const busy = saving.has(bot.id);
        return (
          <BotItem
            key={bot.id}
            name={bot.name}
            initials={bot.initials}
            face={bot.face}
            rowProps={{
              className:
                'opacity-50 transition-opacity duration-fast ease-standard hover:opacity-100 has-focus-visible:opacity-100',
            }}
            aria-label={label}
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={() => onPlace(bot)}
            action={
              <IconButton
                size="xs"
                variant="quiet"
                // The row is the control people and screen readers reach; the plus only shows where to click.
                aria-hidden
                title={label}
                tabIndex={-1}
                disabled={busy}
                onClick={() => onPlace(bot)}
              >
                <Plus />
              </IconButton>
            }
          />
        );
      })}
    </BotList>
  );
}
