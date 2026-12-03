import { createFileRoute } from '@tanstack/react-router';
import { BotGroupChatScreen } from '@/features/bots/screens/bot-group-chat';

/**
 * `/bots/group-chats/$groupChatId`: a group chat with several of the reader's
 * bots, under Employees. Its static `group-chats` segment ranks above a bot's
 * `$botId`, so the two never meet. Like a bot's chat it is the pane (`full`)
 * with its own bar: the members' faces, the room's name and its menu.
 */
export const Route = createFileRoute('/_authenticated/bots/group-chats/$groupChatId')({
  staticData: { pane: 'full', bar: 'own' },
  component: BotGroupChatRoute,
});

function BotGroupChatRoute() {
  const { groupChatId } = Route.useParams();
  // Keyed, so moving between two rooms starts each afresh, its draft included.
  return <BotGroupChatScreen key={groupChatId} groupChatId={groupChatId} />;
}
