import { useParams } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { BotChatScreen } from './bot-chat/bot-chat';

/**
 * A bot's chat as the page of a `…/bots/$botId` route, wherever it is
 * mounted: inside a section or in Employees. It reads the bot from the
 * address and keys the screen by it, so moving between two bots starts the
 * chat afresh, its draft included. The route declares the pane (`full`, with
 * its own bar) and hands over the session drawn beside the chat, the sessions
 * module's; this owns what fills it.
 */
export function BotChatRoute({
  session,
}: {
  session: (sessionId: string, controlsIn: HTMLElement | null) => ReactNode;
}) {
  const { botId } = useParams({ strict: false });
  return botId ? <BotChatScreen key={botId} botId={botId} session={session} /> : null;
}
