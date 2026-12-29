import {
  ActivityPanelHead,
  BotAvatar,
  IconButton,
  type MascotMood,
  StatusDot,
  type StatusState,
} from '@oppenheimer/design-system-web';
import { Pencil, X } from '@oppenheimer/design-system-web/icons';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import {
  useBotWaitingOnYou,
  useBotWorking,
  useHostPresence,
} from '@oppenheimer/frontend-consumer/react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

/**
 * Who the bot is, at the panel's top: its face with the way to change it, its
 * name, and whether it is working or, at rest, whether the host it runs on is
 * connected. A bot with no host of its own has no connection to report. The
 * face acts it out, and asks for you while the bot waits on you.
 */
export function BotPanelHead({ bot, onClose }: { bot: BotEntity; onClose: () => void }) {
  const { t } = useTranslation();
  const working = useBotWorking(bot.id);
  const waiting = useBotWaitingOnYou(bot.id);
  const { data: online } = useHostPresence({
    enabled: bot.homeHostId !== null,
    select: (hosts) => hosts.find((host) => host.id === bot.homeHostId)?.online ?? null,
  });
  const state = stateOf(working, online);
  const edit = t('bots.chat.panel.edit', { name: bot.name });

  return (
    <ActivityPanelHead
      avatar={
        <BotAvatar
          option={{ initials: bot.initials }}
          size={96}
          face={bot.face}
          mood={moodOf(state, waiting)}
        />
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
        state ? (
          <StatusDot state={DOTS[state]} density="compact" pulse={state === 'working'}>
            {t(`bots.chat.panel.state.${state}`)}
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

type HeadState = 'working' | 'connected' | 'offline';

const DOTS = {
  working: 'running',
  connected: 'completed',
  offline: 'idle',
} as const satisfies Record<HeadState, StatusState>;

function stateOf(working: boolean, online: boolean | null | undefined): HeadState | null {
  if (working) return 'working';
  if (online === null || online === undefined) return null;
  return online ? 'connected' : 'offline';
}

function moodOf(state: HeadState | null, waiting: boolean): MascotMood {
  if (waiting) return 'needs';
  if (state === 'working') return 'working';
  return state === 'offline' ? 'asleep' : 'idle';
}
