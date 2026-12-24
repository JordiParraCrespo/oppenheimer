import { ChatTabSkeleton } from '@oppenheimer/design-system-web';
import { useBot } from '@oppenheimer/frontend-consumer/react';
import { BotTab } from './bot-tab';

/**
 * A bot's tab not on screen, read by its id (the walk of every bot knows
 * nothing of one past it): a placeholder while it loads, nothing once the bot
 * is gone.
 */
export function ListedBotTab({ botId, onClose }: { botId: string; onClose: () => void }) {
  const { data: bot, isPending } = useBot(botId);
  if (bot) return <BotTab bot={bot} active={false} onClose={onClose} />;
  // The bot has not answered yet: the tab holds its place.
  return isPending ? <ChatTabSkeleton /> : null;
}
