import { SettingsTitle } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import { AgentVisibility } from '../sections/agent-visibility';
import { ClaudeRemoteControl } from '../sections/claude-remote-control';

/**
 * Settings → Agents: the account's Claude Code switch, which every host
 * follows, then which agents New session's engine picker offers on this
 * device.
 */
export function AgentsSettingsScreen() {
  const { t } = useTranslation();

  return (
    <>
      <SettingsTitle
        title={t('settings.agents.title')}
        description={t('settings.agents.pageHint')}
      />
      <ClaudeRemoteControl />
      <AgentVisibility />
    </>
  );
}
