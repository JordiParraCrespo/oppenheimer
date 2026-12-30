import { BotAvatar, ChatFace } from '@oppenheimer/design-system-web';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { BotPresenceDot } from '../../../components/bot-presence-dot';
import { useBotPresence } from '../../../hooks/use-bot-presence';

/**
 * The bot over its chat: its character acting out what it is doing, its name
 * and whether it is working or connected. Pressing it shows or hides the
 * panel beside the chat, where all the rest about the bot is.
 */
export function BotChatFace({
  bot,
  panelShown,
  onPanelShownChange,
  ref,
}: {
  bot: BotEntity;
  panelShown: boolean;
  onPanelShownChange: (shown: boolean) => void;
  ref?: Ref<HTMLButtonElement>;
}) {
  const { t } = useTranslation();
  const { presence, mood } = useBotPresence(bot);

  return (
    <ChatFace
      ref={ref}
      avatar={
        <BotAvatar
          option={{ initials: bot.initials }}
          size={76}
          className="max-md:size-17!"
          face={bot.face}
          mood={mood}
        />
      }
      status={presence ? <BotPresenceDot presence={presence} dotOnly /> : null}
      aria-expanded={panelShown}
      title={t(panelShown ? 'bots.chat.panel.hide' : 'bots.chat.panel.show', { name: bot.name })}
      onClick={() => onPanelShownChange(!panelShown)}
    >
      {bot.name}
    </ChatFace>
  );
}
