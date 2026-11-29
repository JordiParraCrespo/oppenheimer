import { PillTab, PillTabs, SettingsTitle } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import { useAgentsSettingsTab } from '../hooks/use-agents-settings-tab';
import { AGENTS_SETTINGS_TABS, type AgentsSettingsTab } from '../lib/agents-settings-search';
import { AgentVisibility } from '../sections/agent-visibility';
import { ClaudeRemoteControl } from '../sections/claude-remote-control';

/**
 * Settings → Agents, in two tabs (`?tab=`): New session, which agents its
 * engine picker offers on this device; and Claude Code, the account's own
 * settings for it, which every host follows.
 */
export function AgentsSettingsScreen() {
  const { t } = useTranslation();
  const { tab, setTab } = useAgentsSettingsTab();

  return (
    <>
      <SettingsTitle
        title={t('settings.agents.title')}
        description={t('settings.agents.pageHint')}
      />
      <PillTabs
        size="sm"
        aria-label={t('settings.agents.tabs.label')}
        value={tab}
        onValueChange={(next) => setTab(next as AgentsSettingsTab)}
      >
        {AGENTS_SETTINGS_TABS.map((id) => (
          <PillTab key={id} value={id}>
            {t(`settings.agents.tabs.${id}`)}
          </PillTab>
        ))}
      </PillTabs>
      {tab === 'new-session' ? <AgentVisibility /> : <ClaudeRemoteControl />}
    </>
  );
}
