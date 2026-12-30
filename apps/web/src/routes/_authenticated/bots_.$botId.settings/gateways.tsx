import { createFileRoute } from '@tanstack/react-router';
import { botGatewaysSearchSchema } from '@/bots/lib/bot-gateways-search';
import { BotGatewaysScreen } from '@/bots/screens/bot-gateways/bot-gateways';

export const Route = createFileRoute('/_authenticated/bots_/$botId/settings/gateways')({
  validateSearch: botGatewaysSearchSchema,
  component: BotGatewaysRoute,
});

function BotGatewaysRoute() {
  const { botId } = Route.useParams();
  return <BotGatewaysScreen botId={botId} />;
}
