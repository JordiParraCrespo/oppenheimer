import { ActivityPanelSection } from '@oppenheimer/design-system-web';
import { useSuspenseBotPermissions } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { BotPanelGrant } from './bot-panel-grant';
import { BotPanelRules } from './bot-panel-rules';
import { BotPanelToolGroup } from './bot-panel-tool-group';

/** What waits for the permissions read: each group of tools with its choice, the owner's rules, and the standing yeses where there are any. */
export function BotPanelSettings({ botId }: { botId: string }) {
  const { t } = useTranslation();
  const { data: permissions, error } = useSuspenseBotPermissions(botId);
  const add = useRef<HTMLButtonElement>(null);

  return (
    <>
      <ActivityPanelSection label={t('bots.settings.permissions.tools')}>
        <ErrorAlert error={error} fallback={t('bots.settings.permissions.loadFailed')} />
        {permissions.groups.map((setting) => (
          <BotPanelToolGroup
            key={setting.group}
            botId={botId}
            preset={permissions.preset}
            setting={setting}
          />
        ))}
      </ActivityPanelSection>
      <BotPanelRules botId={botId} permissions={permissions} addRef={add} />
      {permissions.grants.length > 0 ? (
        <ActivityPanelSection label={t('bots.settings.permissions.grants')}>
          {permissions.grants.map((grant) => (
            <BotPanelGrant
              key={grant.id}
              botId={botId}
              grant={grant}
              onRemoved={() => add.current?.focus()}
            />
          ))}
        </ActivityPanelSection>
      ) : null}
    </>
  );
}
