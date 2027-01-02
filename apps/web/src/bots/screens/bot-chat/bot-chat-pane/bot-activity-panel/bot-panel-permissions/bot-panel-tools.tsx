import { ActivityPanelSection } from '@oppenheimer/design-system-web';
import { useSuspenseBotPermissions } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { BotPanelGrant } from './bot-panel-grant';
import { BotPanelRules } from './bot-panel-rules';
import { BotPanelToolGroup } from './bot-panel-tool-group';

/** Each group of the bot's tools with its choice, the owner's rules, and the standing yeses where there are any. */
export function BotPanelTools({ botId }: { botId: string }) {
  const { t } = useTranslation();
  const { data: permissions, error } = useSuspenseBotPermissions(botId);

  return (
    <>
      <ActivityPanelSection label={t('bots.settings.permissions.tools')}>
        <ErrorAlert error={error} fallback={t('bots.settings.permissions.loadFailed')} />
        {permissions.groups.map((setting) => (
          <BotPanelToolGroup key={setting.group} botId={botId} setting={setting} />
        ))}
      </ActivityPanelSection>
      <BotPanelRules botId={botId} rules={permissions.rules} />
      {permissions.grants.length > 0 ? (
        <ActivityPanelSection label={t('bots.settings.permissions.grants')}>
          {permissions.grants.map((grant) => (
            <BotPanelGrant key={grant.id} botId={botId} grant={grant} />
          ))}
        </ActivityPanelSection>
      ) : null}
    </>
  );
}
