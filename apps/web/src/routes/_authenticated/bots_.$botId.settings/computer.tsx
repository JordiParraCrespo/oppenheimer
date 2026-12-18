import { createFileRoute } from '@tanstack/react-router';
import { BotComputerScreen } from '@/features/bots/screens/bot-computer';

export const Route = createFileRoute('/_authenticated/bots_/$botId/settings/computer')({
  component: BotComputerRoute,
});

function BotComputerRoute() {
  const { botId } = Route.useParams();
  return <BotComputerScreen botId={botId} />;
}
