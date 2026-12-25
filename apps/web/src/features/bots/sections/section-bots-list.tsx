import {
  BotList,
  DragProvider,
  SidebarEmptyRow,
  SortableGroup,
} from '@oppenheimer/design-system-web';
import { type BotEntity, botMatchesQuery } from '@oppenheimer/frontend-consumer';
import {
  useBots,
  useBotsStoppedShort,
  useSuspenseSectionBots,
} from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, useDragLabels, useOfflineOnce } from '@oppenheimer/frontend-web';
import type { BotSection } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';
import { BotDragOverlay } from '@/features/bots/components/bot-drag-overlay';
import { SectionBotsElsewhere } from '@/features/bots/components/section-bots-elsewhere';
import { useRememberSectionBotCount } from '@/features/bots/hooks/use-remember-section-bot-count';
import { useSectionBotOrder } from '@/features/bots/hooks/use-section-bot-order';
import { SECTION_NAMES } from '@/features/bots/lib/section-names';
import { SectionBotRow } from './section-bot-row';

const NO_BOTS: BotEntity[] = [];
const noBots = () => NO_BOTS;

/**
 * The bots placed in `section`, in the Employees order. Before the first, a line says so and offers the
 * heading's menu (`onAdd`), where a bot is made or placed here. A row's Hide
 * is the heading's write (`onHide`), like the menu's checks. A refetch that
 * fails keeps the rows and says so above them.
 *
 * The rows drag into another place (`useSectionBotOrder`), by pointer or by
 * keyboard (Space picks a row up, Enter still opens it), on the heading's
 * own `DragProvider`. The order is the one Employees draws, so a drop here
 * moves the bot there and under every other heading that lists it.
 *
 * `query`, the heading's settled search, narrows the rows to the bots whose
 * name holds it. While it does, no row drags, since a drop would lose the
 * places of the bots it hides. Under its rows it also lists, faded, the
 * bots that match but are not placed here, from every bot the workspace
 * has (`SectionBotsElsewhere`): a click on one places it here (`onPlace`,
 * the heading's write), and it stays still while that is in flight
 * (`saving`). A search that matches nothing, here or elsewhere, says so;
 * not before every bot has been read, and a read that fails says that
 * instead, so a match elsewhere is never reported as none.
 */
export function SectionBotsList({
  section,
  onAdd,
  onHide,
  onPlace,
  saving,
  query = '',
}: {
  section: BotSection;
  onAdd: () => void;
  onHide: (bot: BotEntity) => void;
  onPlace: (bot: BotEntity) => void;
  saving: ReadonlyMap<string, readonly BotSection[]>;
  query?: string;
}) {
  const { t } = useTranslation();
  const { data: listed, error } = useSuspenseSectionBots(section);
  // The section's bots are picked out of the walk of every bot: when it stopped short, a bot
  // placed here may be past it, so the list says so and never that the section has none.
  const stoppedShort = useBotsStoppedShort();
  const loadError = useOfflineOnce(error);
  const { bots, group, handlers, error: moveError, reset } = useSectionBotOrder(section, listed);
  const dragLabels = useDragLabels();
  useRememberSectionBotCount(section, bots.length);
  const term = query.trim();
  const matched = bots.filter((bot) => botMatchesQuery(bot, term));
  // Without a search the list reads no bot, so a change to one elsewhere redraws nothing here.
  const all = useBots({ select: term ? undefined : noBots });
  const placed = new Set(bots.map((bot) => bot.id));
  const elsewhere = term
    ? (all.data ?? []).filter((bot) => !placed.has(bot.id) && botMatchesQuery(bot, term))
    : [];
  // Only a read of every bot can say nothing matches elsewhere.
  const searchedEverywhere = all.data !== undefined;

  return (
    <>
      <ErrorAlert error={loadError} fallback={t('bots.sidebar.loadFailed')} className="mx-3 mb-2" />
      <ErrorAlert
        error={stoppedShort}
        fallback={t('bots.sidebar.loadFailed')}
        className="mx-3 mb-2"
      />
      <ErrorAlert
        error={moveError}
        fallback={t('bots.sidebar.moveFailed')}
        onDismiss={reset}
        className="mx-3 mb-2"
      />
      <ErrorAlert
        error={term ? all.error : null}
        fallback={t('bots.sidebar.loadFailed')}
        className="mx-3 mb-2"
      />
      {!term && bots.length === 0 && !stoppedShort ? (
        <SidebarEmptyRow className="ml-3.5">
          {t('bots.section.empty')}{' '}
          <button type="button" onClick={onAdd}>
            {t('bots.section.add')}
          </button>
        </SidebarEmptyRow>
      ) : null}
      {term && searchedEverywhere && matched.length === 0 && elsewhere.length === 0 ? (
        <SidebarEmptyRow className="ml-3.5">
          {t('bots.sidebar.noMatch', { query: term })}
        </SidebarEmptyRow>
      ) : null}
      {matched.length > 0 ? (
        <DragProvider
          {...handlers}
          labels={dragLabels}
          overlay={(active) => (
            <BotDragOverlay bot={bots.find((candidate) => candidate.id === active.id)} />
          )}
        >
          <SortableGroup
            id={group}
            items={matched.map((bot) => bot.id)}
            accepts={term ? [] : ['bot']}
            data={{ label: t('bots.section.heading') }}
          >
            <BotList className="mx-3">
              {matched.map((bot) => (
                <SectionBotRow
                  key={bot.id}
                  bot={bot}
                  section={section}
                  dragDisabled={Boolean(term)}
                  onHide={() => onHide(bot)}
                />
              ))}
            </BotList>
          </SortableGroup>
        </DragProvider>
      ) : null}
      {elsewhere.length > 0 ? (
        <SectionBotsElsewhere
          bots={elsewhere}
          where={t(SECTION_NAMES[section])}
          saving={saving}
          onPlace={onPlace}
        />
      ) : null}
    </>
  );
}
