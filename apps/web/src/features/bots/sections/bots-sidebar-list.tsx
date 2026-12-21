import {
  DragProvider,
  SidebarEmptyRow,
  SortableGroup,
  sortableProjectId,
} from '@oppenheimer/design-system-web';
import { type BotGroupSection } from '@oppenheimer/frontend-consumer';
import { useSuspenseBotsAndGroups } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, SidebarSearchField, useDragLabels } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BotDragOverlay } from '@/features/bots/components/bot-drag-overlay';
import { BotGroupDragOverlay } from '@/features/bots/components/bot-group-drag-overlay';
import { BotsFilterMenu } from '@/features/bots/components/bots-filter-menu';
import { GROUPS, useBotOrder } from '@/features/bots/hooks/use-bot-order';
import { BotPinsContext, useBotPins } from '@/features/bots/hooks/use-bot-pins';
import { useHiddenBots } from '@/features/bots/hooks/use-hidden-bots';
import { useUngroupedPlace } from '@/features/bots/hooks/use-ungrouped-place';
import { groupOrder, sectionKey } from '@/features/bots/lib/bot-groups';
import { BotGroup } from './bot-group';
import { BotsEmptyCard } from './bots-empty-card';
import { NewGroup } from './new-group';
import { PinnedBots } from './pinned-bots';

/**
 * The Employees sidebar under its brand row: Search bots and its filter menu,
 * then the groups in their order with Ungrouped among them (last until the
 * reader drags it), then New group. It reads the bots and the groups under
 * Suspense, side by side, and holds what the sections share: the settled
 * search, which are folded, and the bots the reader hid (`useHiddenBots`, from
 * a row's menu or the filter menu's Show bots). The half-typed search lives in
 * the field and each section's clock in the section, so a keystroke or a tick
 * does not redraw the rows. Before the first bot the list opens on the
 * design's empty card. A refetch that fails keeps the sections and says so
 * above them.
 *
 * The bots drag into another place in their group or into another group
 * (`useBotOrder`), and the groups by their heads into another order, on the
 * sidebar's own `DragProvider`, Ungrouped's head among them (its place kept
 * on this device, `useUngroupedPlace`); not while a search narrows the
 * list, since a drop would lose the places of what it hides. A drop beside
 * a hidden bot keeps the hidden bot's place.
 *
 * The bots the reader pinned (`useBotPins`), from a row's menu or by
 * dropping one on Pinned, are drawn above the groups instead of in them,
 * still narrowed by the search.
 */
export function BotsSidebarList() {
  const { t } = useTranslation();
  // `stoppedShort`: more bots or groups than the walk reads, or a page of it failed.
  const { bots, groups, stoppedShort, error } = useSuspenseBotsAndGroups();
  const [query, setQuery] = useState('');
  const [closed, setClosed] = useState<string[]>([]);
  const term = query.trim();
  const { hidden, setShown, showAll } = useHiddenBots();
  const pins = useBotPins();
  const ungrouped = useUngroupedPlace();
  const { pinned, sections, carrying, handlers, botError, groupError, resetBot, resetGroup } =
    useBotOrder(bots, groups, term, pins, hidden, ungrouped);
  const dragLabels = useDragLabels();
  const drawSection = (section: BotGroupSection) => {
    const key = sectionKey(section);
    return (
      <BotGroup
        key={key}
        section={section}
        groups={groups}
        open={Boolean(term) || !closed.includes(key)}
        onOpenChange={(next) =>
          setClosed((current) => (next ? current.filter((id) => id !== key) : [...current, key]))
        }
        pinnedHere={pinned.filter((bot) => (bot.groupId ?? null) === section.id).length}
        searching={Boolean(term)}
        onHide={(id) => setShown(id, false)}
      />
    );
  };

  return (
    <BotPinsContext value={pins}>
      <div className="mr-3 mb-2 flex items-center gap-1">
        <SidebarSearchField
          onChange={setQuery}
          label={t('bots.sidebar.search')}
          clearLabel={t('bots.sidebar.clearSearch')}
          className="mr-0 mb-0 min-w-0 flex-1"
        />
        <BotsFilterMenu bots={bots} hidden={hidden} onShownChange={setShown} onShowAll={showAll} />
      </div>
      <ErrorAlert error={error} fallback={t('bots.sidebar.loadFailed')} className="mx-3 mb-2" />
      <ErrorAlert
        error={stoppedShort}
        fallback={t('bots.sidebar.loadFailed')}
        className="mx-3 mb-2"
      />
      <ErrorAlert
        error={botError}
        fallback={t('bots.sidebar.moveFailed')}
        onDismiss={resetBot}
        className="mx-3 mb-2"
      />
      <ErrorAlert
        error={groupError}
        fallback={t('bots.sidebar.groupFailed')}
        onDismiss={resetGroup}
        className="mx-3 mb-2"
      />
      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto pb-5">
        {bots.length === 0 ? <BotsEmptyCard /> : null}
        {term && sections.length === 0 && pinned.length === 0 && bots.length > 0 ? (
          <SidebarEmptyRow className="mt-2 ml-3.5">
            {t('bots.sidebar.noMatch', { query: term })}
          </SidebarEmptyRow>
        ) : null}
        <DragProvider
          {...handlers}
          labels={dragLabels}
          overlay={(active) =>
            active.data.type === 'project' ? (
              <BotGroupDragOverlay name={active.data.label ?? ''} />
            ) : (
              <BotDragOverlay bot={bots.find((candidate) => candidate.id === active.id)} />
            )
          }
        >
          {pinned.length > 0 || carrying ? (
            <PinnedBots
              bots={pinned}
              groups={groups}
              searching={Boolean(term)}
              onHide={(id) => setShown(id, false)}
            />
          ) : null}
          <SortableGroup
            id={GROUPS}
            items={groupOrder(sections).map(sortableProjectId)}
            accepts={['project']}
          >
            {sections.map(drawSection)}
          </SortableGroup>
        </DragProvider>
        <NewGroup />
      </div>
    </BotPinsContext>
  );
}
