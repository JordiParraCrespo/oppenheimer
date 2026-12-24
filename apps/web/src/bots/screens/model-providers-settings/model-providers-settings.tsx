import { Callout, PillTab, PillTabs, SettingsTitle } from '@oppenheimer/design-system-web';
import { useDeploymentCapabilities } from '@oppenheimer/frontend-core/react';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { MODEL_PROVIDER_TABS, type ModelProviderTab } from '../../lib/model-providers-search';
import { ConnectedProvidersCount } from './connected-providers-count';
import { useModelProvidersTab } from './hooks/use-model-providers-tab';
import { ModelProviders } from './model-providers/model-providers';
import { ModelProvidersSkeleton } from './model-providers/model-providers-skeleton';
import { UtilityModelSection } from './utility-model';
import { UtilityModelSkeleton } from './utility-model-skeleton';
import { VoiceSettingsSection } from './voice-settings/voice-settings';
import { VoiceSettingsSkeleton } from './voice-settings/voice-settings-skeleton';

/**
 * Settings → Model providers, in three tabs (`?tab=`): Providers, one row per
 * provider, bots' and voice-only, with whether the workspace has a key for
 * it; Voice, which of them hears dictation, speaks voice notes and tidies
 * a transcript; and Titles, which names sessions. A server with no sealing
 * key says so above both, and the key edits are off. Each tab reads under its own `QueryState`, keyed, so a
 * switch shows the other's placeholder rather than the last tab's failure.
 */
export function ModelProvidersSettingsScreen() {
  const { t } = useTranslation();
  const { data: deployment } = useDeploymentCapabilities();
  const { tab, setTab } = useModelProvidersTab();
  return (
    <>
      <SettingsTitle title={t('settings.modelProviders.title')} />
      {deployment && !deployment.bot_providers ? (
        <Callout className="mb-4">{t('settings.modelProviders.unavailable')}</Callout>
      ) : null}
      {/* The tabs sit 16px over what they switch, not the page's 40px between sections. */}
      <div className="flex flex-col gap-4">
        <PillTabs
          size="sm"
          aria-label={t('settings.modelProviders.tabs.label')}
          value={tab}
          onValueChange={(next) => setTab(next as ModelProviderTab)}
        >
          {MODEL_PROVIDER_TABS.map((id) => (
            <PillTab
              key={id}
              value={id}
              count={id === 'providers' ? <ConnectedProvidersCount /> : undefined}
            >
              {t(`settings.modelProviders.tabs.${id}`)}
            </PillTab>
          ))}
        </PillTabs>
        <div className="flex flex-col gap-10">
          {tab === 'providers' ? (
            <QueryState key="providers">
              <QueryState.Pending>
                <ModelProvidersSkeleton />
              </QueryState.Pending>
              <QueryState.Error fallback={t('settings.modelProviders.loadFailed')} />
              <QueryState.Data>
                <ModelProviders />
              </QueryState.Data>
            </QueryState>
          ) : tab === 'utility' ? (
            <QueryState key="utility">
              <QueryState.Pending>
                <UtilityModelSkeleton />
              </QueryState.Pending>
              <QueryState.Error fallback={t('settings.modelProviders.utility.loadFailed')} />
              <QueryState.Data>
                <UtilityModelSection />
              </QueryState.Data>
            </QueryState>
          ) : (
            <QueryState key="voice">
              <QueryState.Pending>
                <VoiceSettingsSkeleton />
              </QueryState.Pending>
              <QueryState.Error fallback={t('settings.modelProviders.voice.loadFailed')} />
              <QueryState.Data>
                <VoiceSettingsSection />
              </QueryState.Data>
            </QueryState>
          )}
        </div>
      </div>
    </>
  );
}
