import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import type { ModelProviderTab } from '../../lib/model-providers-search';
import { ModelProviders } from './model-providers/model-providers';
import { ModelProvidersSkeleton } from './model-providers/model-providers-skeleton';
import { UtilityModelSection } from './utility-model';
import { UtilityModelSkeleton } from './utility-model-skeleton';
import { VoiceSettingsSection } from './voice-settings/voice-settings';
import { VoiceSettingsSkeleton } from './voice-settings/voice-settings-skeleton';

/**
 * What the open tab shows, read under its own `QueryState`, keyed, so a
 * switch shows the other's placeholder rather than the last tab's failure.
 */
export function ModelProvidersTabPanel({ tab }: { tab: ModelProviderTab }) {
  const { t } = useTranslation();
  switch (tab) {
    case 'providers':
      return (
        <QueryState key="providers">
          <QueryState.Pending>
            <ModelProvidersSkeleton />
          </QueryState.Pending>
          <QueryState.Error fallback={t('settings.modelProviders.loadFailed')} />
          <QueryState.Data>
            <ModelProviders />
          </QueryState.Data>
        </QueryState>
      );
    case 'utility':
      return (
        <QueryState key="utility">
          <QueryState.Pending>
            <UtilityModelSkeleton />
          </QueryState.Pending>
          <QueryState.Error fallback={t('settings.modelProviders.utility.loadFailed')} />
          <QueryState.Data>
            <UtilityModelSection />
          </QueryState.Data>
        </QueryState>
      );
    case 'voice':
      return (
        <QueryState key="voice">
          <QueryState.Pending>
            <VoiceSettingsSkeleton />
          </QueryState.Pending>
          <QueryState.Error fallback={t('settings.modelProviders.voice.loadFailed')} />
          <QueryState.Data>
            <VoiceSettingsSection />
          </QueryState.Data>
        </QueryState>
      );
  }
}
