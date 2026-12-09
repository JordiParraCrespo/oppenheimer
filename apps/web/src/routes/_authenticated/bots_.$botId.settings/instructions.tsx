import { createFileRoute } from '@tanstack/react-router';
import { instructionsSearchSchema } from '@/features/bots/lib/document-files';
import { BotInstructionsScreen } from '@/features/bots/screens/bot-instructions';

export const Route = createFileRoute('/_authenticated/bots_/$botId/settings/instructions')({
  validateSearch: instructionsSearchSchema,
  component: BotInstructionsRoute,
});

function BotInstructionsRoute() {
  const { botId } = Route.useParams();
  const { file } = Route.useSearch();
  return <BotInstructionsScreen botId={botId} file={file} />;
}
