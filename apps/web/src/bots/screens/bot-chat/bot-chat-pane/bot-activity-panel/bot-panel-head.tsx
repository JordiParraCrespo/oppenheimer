import { ActivityPanelHead, BotAvatar, IconButton } from '@oppenheimer/design-system-web';
import { Pencil, X } from '@oppenheimer/design-system-web/icons';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { Link, useNavigate } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BotActionsMenu } from '../../../../components/bot-actions-menu';
import { BotPresenceDot } from '../../../../components/bot-presence-dot';
import { DeleteBotDialog } from '../../../../dialogs/delete-bot';
import { useBotPresence } from '../../../../hooks/use-bot-presence';
import { focusOnMount } from '../../../../lib/focus-on-mount';

/**
 * Who the bot is, at the panel's top: its menu (settings, duplicate, delete),
 * its face with the way to change it, its name, and whether it is working or,
 * at rest, whether the host it runs on is connected. A bot with no host of its
 * own has no connection to report. The face acts it out, and asks for you
 * while the bot waits on you.
 */
export function BotPanelHead({
  bot,
  onDuplicate,
  sidebarToggle,
  coversChat,
  onClose,
}: {
  bot: BotEntity;
  onDuplicate: () => void;
  sidebarToggle?: ReactNode;
  /** The face that opened the panel is under it, so the focus moves to its close. */
  coversChat: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { presence, mood } = useBotPresence(bot);
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);
  const hide = t('bots.chat.panel.hide', { name: bot.name });
  const edit = t('bots.chat.panel.edit', { name: bot.name });

  return (
    <>
      <ActivityPanelHead
        leading={
          <>
            {sidebarToggle}
            <BotActionsMenu
              align="start"
              onSettings={() =>
                navigate({ to: '/bots/$botId/settings/profile', params: { botId: bot.id } })
              }
              onDuplicate={onDuplicate}
              onDelete={() => setDeleting(true)}
            />
          </>
        }
        avatar={
          <BotAvatar option={{ initials: bot.initials }} size={104} face={bot.face} mood={mood} />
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
        status={presence ? <BotPresenceDot presence={presence} /> : null}
        action={
          <IconButton
            size="sm"
            variant="quiet"
            aria-label={hide}
            title={hide}
            onClick={onClose}
            ref={coversChat ? focusOnMount : undefined}
          >
            <X />
          </IconButton>
        }
      />
      {deleting ? <DeleteBotDialog bot={bot} onClose={() => setDeleting(false)} /> : null}
    </>
  );
}
