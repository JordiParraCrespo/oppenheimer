import {
  ActivityPanelHead,
  BotAvatar,
  IconButton,
  StatusDot,
  type StatusState,
} from '@oppenheimer/design-system-web';
import { Pencil, X } from '@oppenheimer/design-system-web/icons';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { type BotPresence, useBotPresence } from '@/bots/hooks/use-bot-presence';

/**
 * Who the bot is, at the panel's top: its face with the way to change it, its
 * name, and whether it is working or, at rest, whether the host it runs on is
 * connected. A bot with no host of its own has no connection to report. The
 * face acts it out, and asks for you while the bot waits on you.
 */
export function BotPanelHead({ bot, onClose }: { bot: BotEntity; onClose: () => void }) {
  const { t } = useTranslation();
  const { presence, mood } = useBotPresence(bot);
  const edit = t('bots.chat.panel.edit', { name: bot.name });

  return (
    <ActivityPanelHead
      avatar={
        <BotAvatar option={{ initials: bot.initials }} size={96} face={bot.face} mood={mood} />
      }
      edit={
        <IconButton
          size="sm"
          className="rounded-pill bg-hover-surface"
          aria-label={edit}
          title={edit}
          render={<Link to="/bots/$botId/settings/profile" params={{ botId: bot.id }} />}
        >
          <Pencil />
        </IconButton>
      }
      name={bot.name}
      status={
        presence ? (
          <StatusDot state={DOTS[presence]} density="compact" pulse={presence === 'working'}>
            {t(`bots.chat.panel.state.${presence}`)}
          </StatusDot>
        ) : null
      }
      action={
        <IconButton
          size="sm"
          variant="quiet"
          aria-label={t('bots.chat.panel.hide')}
          title={t('bots.chat.panel.hide')}
          onClick={onClose}
        >
          <X />
        </IconButton>
      }
    />
  );
}

const DOTS = {
  working: 'running',
  connected: 'completed',
  offline: 'idle',
} as const satisfies Record<BotPresence, StatusState>;
