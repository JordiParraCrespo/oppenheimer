import type { BotDocumentEntity } from '@oppenheimer/frontend-consumer';
import { BotSoulCard } from '../../../../components/bot-soul-card';
import { useUnsavedFile } from './hooks/use-unsaved-file';

/** Who the bot is, as a cover that opens the file, or says that it holds unsaved changes. */
export function BotPanelSoul({
  botId,
  document,
  onOpen,
}: {
  botId: string;
  document: BotDocumentEntity;
  onOpen: () => void;
}) {
  return (
    <BotSoulCard
      soul={document}
      unsaved={useUnsavedFile(botId, document.name, document.content)}
      onClick={onOpen}
    />
  );
}
