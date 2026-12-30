import { createFileRoute } from '@tanstack/react-router';
import { BotComputerScreen } from '@/bots/screens/bot-computer/bot-computer';

export const Route = createFileRoute('/_authenticated/bots_/$botId/settings/computer')({
  component: BotComputerRoute,
});

function BotComputerRoute() {
  const { botId } = Route.useParams();
  return <BotComputerScreen botId={botId} />;
}
