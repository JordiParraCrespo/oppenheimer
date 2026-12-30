import { SettingsTitle } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { PersonAbout } from './person-about';
import { PersonAboutSkeleton } from './person-about-skeleton';
import { PersonFacts } from './person-facts';
import { PersonFactsSkeleton } from './person-facts-skeleton';

/**
 * `/settings/memory`: what every bot of the person's knows about them. First
 * what they wrote themselves, which the bots read and never change, then the
 * facts about them the bots learned, each changed on the bot that keeps it.
 * Each reads its own query (what they wrote, and the first page of facts),
 * under one boundary.
 */
export function PersonMemoryScreen() {
  const { t } = useTranslation();

  return (
    <>
      <SettingsTitle title={t('settings.memory.title')} />
      <QueryState>
        <QueryState.Pending>
          <PersonAboutSkeleton />
          <PersonFactsSkeleton />
        </QueryState.Pending>
        <QueryState.Error fallback={t('settings.memory.loadFailed')} />
        <QueryState.Data>
          <PersonAbout />
          <PersonFacts />
        </QueryState.Data>
      </QueryState>
    </>
  );
}
