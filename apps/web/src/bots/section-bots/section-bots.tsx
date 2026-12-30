import {
  SidebarFoldLabel,
  SidebarFoldPanel,
  SidebarListHead,
} from '@oppenheimer/design-system-web';
import { ErrorAlert, QueryState } from '@oppenheimer/frontend-web';
import type { BotSection } from '@oppenheimer/shared/schemas/bot';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNewBot } from '../hooks/use-create-bot';
import { useFoldedBots } from './hooks/use-folded-bots';
import { usePlaceBot } from './hooks/use-place-bot';
import { rememberedBotCount } from './lib/section-bot-count';
import { SectionBotFaces } from './section-bot-faces/section-bot-faces';
import { SectionBotsList } from './section-bots-list';
import { SectionBotsMenu } from './section-bots-menu';
import { SectionBotsRowsSkeleton } from './section-bots-rows-skeleton';

/**
 * The Bots heading a console section's sidebar carries beside its own list:
 * the bots placed in `section`, and a plus whose menu makes one there or
 * picks which of the others it lists. The heading owns that menu's open
 * state, since the empty line opens it too, and every write to where a bot
 * shows (`usePlaceBot`), so one alert under the heading says when one fails.
 * The heading needs no read and stays in every state;
 * the rows are read under Suspense. The label folds the rows away
 * (`useFoldedBots`), the panel closing on its height, and a fold leaves the bots' faces beside the label
 * (`SectionBotFaces`), the plus and its alerts.
 *
 * A `search` is drawn at the top of the panel, so it folds away with the
 * rows and shows only while they do; `query`, its settled value, narrows the
 * rows. A heading with neither lists every bot (`SearchableSectionBots` is
 * the one that searches).
 */
export function SectionBots({
  section,
  search,
  query = '',
}: {
  section: BotSection;
  search?: ReactNode;
  query?: string;
}) {
  const { t } = useTranslation();
  const [menuOpen, setMenuOpen] = useState(false);
  const { saving, place, error: placeError, reset: resetPlace } = usePlaceBot(section);
  const fold = useFoldedBots(section);
  const newBot = useNewBot(section);

  return (
    <section aria-label={t('bots.section.heading')} className="pb-3">
      <SidebarListHead
        label={
          <SidebarFoldLabel open={fold.open} onOpenChange={fold.setOpen}>
            {t('bots.section.heading')}
          </SidebarFoldLabel>
        }
        summary={
          fold.open ? null : (
            <SectionBotFaces section={section} onUnfold={() => fold.setOpen(true)} />
          )
        }
      >
        <SectionBotsMenu
          section={section}
          open={menuOpen}
          onOpenChange={setMenuOpen}
          creating={newBot.pending}
          onCreate={newBot.create}
          saving={saving}
          onPlace={place}
        />
      </SidebarListHead>
      <ErrorAlert
        error={newBot.error}
        fallback={t('bots.sidebar.createFailed')}
        onDismiss={newBot.reset}
        className="mx-3 mb-2"
      />
      <ErrorAlert
        error={placeError}
        fallback={t('bots.settings.profile.showsInFailed')}
        onDismiss={resetPlace}
        className="mx-3 mb-2"
      />
      <SidebarFoldPanel open={fold.open}>
        {search}
        <QueryState>
          <QueryState.Pending>
            <SectionBotsRowsSkeleton count={rememberedBotCount(section)} />
          </QueryState.Pending>
          <QueryState.Error fallback={t('bots.sidebar.loadFailed')} className="mx-3" offlineOnce />
          <QueryState.Data>
            <SectionBotsList
              section={section}
              onAdd={() => setMenuOpen(true)}
              onHide={(bot) => place(bot, false)}
              onPlace={(bot) => {
                if (!saving.has(bot.id)) place(bot, true);
              }}
              saving={saving}
              query={query}
            />
          </QueryState.Data>
        </QueryState>
      </SidebarFoldPanel>
    </section>
  );
}
