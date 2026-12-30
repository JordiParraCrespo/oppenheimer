import { createFileRoute } from '@tanstack/react-router';
import { instructionsSearchSchema } from '@/bots/lib/document-files';
import { BotInstructionsScreen } from '@/bots/screens/bot-instructions/bot-instructions';

export const Route = createFileRoute('/_authenticated/bots_/$botId/settings/instructions')({
  validateSearch: instructionsSearchSchema,
  component: BotInstructionsRoute,
});

function BotInstructionsRoute() {
  const { botId } = Route.useParams();
  const { file } = Route.useSearch();
  return <BotInstructionsScreen botId={botId} file={file} />;
}
