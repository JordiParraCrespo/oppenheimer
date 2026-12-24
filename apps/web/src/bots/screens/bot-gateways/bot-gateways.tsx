import { PillTab, PillTabs, SettingsTitle } from '@oppenheimer/design-system-web';
import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { BOT_GATEWAY_TABS, type BotGatewayTab } from '../../lib/bot-gateways-search';
import { BotSlackPanel } from './bot-slack-panel/bot-slack-panel';
import { BotTelegramPanel } from './bot-telegram-panel/bot-telegram-panel';
import { BotUrgentNotices } from './bot-urgent-notices';
import { BotWhatsappPanel } from './bot-whatsapp-panel/bot-whatsapp-panel';
import { useBotGatewaysTab } from './hooks/use-bot-gateways-tab';

/**
 * `/bots/$botId/settings/gateways`: where people reach the bot, one tab per
 * channel. WhatsApp: each number with the groups and people this bot answers
 * there. Telegram: the Telegram bots it answers on. Slack: its own Slack app.
 * Above them, where its urgent notices also go. Only the tab on screen is read.
 */
export function BotGatewaysScreen({ botId }: { botId: string }) {
  const { t } = useTranslation();
  const { tab, setTab } = useBotGatewaysTab();
  const Panel = GATEWAY_PANELS[tab];

  return (
    <>
      <SettingsTitle title={t('bots.settings.gateways.title')} />
      <div className="flex flex-col gap-4">
        <BotUrgentNotices botId={botId} />
        <PillTabs
          size="sm"
          aria-label={t('bots.settings.gateways.tabs.label')}
          value={tab}
          onValueChange={(next) => setTab(next as BotGatewayTab)}
        >
          {BOT_GATEWAY_TABS.map((id) => (
            <PillTab key={id} value={id} data-testid={`bot-gateway-tab-${id}`}>
              {t(`bots.settings.gateways.tabs.${id}`)}
            </PillTab>
          ))}
        </PillTabs>
        <div className="flex flex-col gap-6">
          <Panel key={tab} botId={botId} />
        </div>
      </div>
    </>
  );
}

/** One panel per tab; a new gateway is a tab id, a panel and a line here. */
const GATEWAY_PANELS: Record<BotGatewayTab, ComponentType<{ botId: string }>> = {
  whatsapp: BotWhatsappPanel,
  telegram: BotTelegramPanel,
  slack: BotSlackPanel,
};
