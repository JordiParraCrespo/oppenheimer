import { createFileRoute } from '@tanstack/react-router';
import { BotSideChat } from '@/features/bots/sections/bot-side-chat';
import { inboxSearchSchema } from '@/features/inbox/lib/inbox-search';
import { InboxScreen } from '@/features/inbox/screens/inbox';
import { SideSession } from '@/features/sessions/sections/side-session';

/**
 * The Inbox: what needs you, a page of its own and the rail's first item.
 * Its list is the console's sidebar, as every page's list is, and the pane
 * holds its deck under the page bar, which the screen draws (`bar: 'own'`)
 * with the item's place in it. On a phone the list is the page and its head
 * is the top edge, leading with the menu toggle. The search names the item
 * on the deck, the list's words (`?q=`) and its facets. A bot's chat is the
 * bots feature's; the route composes it in, for a bot's notice to be
 * answered on its card; so is a session's, streamed as on its own page,
 * for a session left unattended, without reading its turn.
 */
export const Route = createFileRoute('/_authenticated/inbox')({
  validateSearch: inboxSearchSchema,
  staticData: { pane: 'full', bar: 'own' },
  component: InboxRoute,
});

function InboxRoute() {
  return (
    <InboxScreen
      botChat={(botId) => <BotSideChat botId={botId} />}
      sessionChat={(sessionId) => <SideSession sessionId={sessionId} readOnOpen={false} />}
    />
  );
}
