import { createFileRoute } from '@tanstack/react-router';
import { BotChatScreen } from '@/bots/screens/bot-chat/bot-chat';
import { besideSession } from '@/sessions/side-session/side-session';

/**
 * `/bots/$botId`: a bot's chat. It is the pane (`full`): a transcript that
 * scrolls under the bot's face, and the composer at the foot. It has no bar
 * (`bar: 'own'` keeps the shell's away): the sidebar toggle and the wrench
 * float in its corners, and the face opens the panel with all about the bot.
 */
export const Route = createFileRoute('/_authenticated/bots/$botId')({
  staticData: { pane: 'full', bar: 'own' },
  component: BotChatRoute,
});

function BotChatRoute() {
  const { botId } = Route.useParams();
  // Keyed, so moving between two bots starts the chat afresh (its draft included).
  return <BotChatScreen key={botId} botId={botId} session={besideSession} />;
}
