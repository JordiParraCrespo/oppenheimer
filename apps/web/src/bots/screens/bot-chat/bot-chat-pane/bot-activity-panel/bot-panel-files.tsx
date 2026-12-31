import { KeepsakeCardGrid } from '@oppenheimer/design-system-web';
import { useSuspenseBotDocuments } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import type { BotDocumentName } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';
import { BotPanelInstructions } from './bot-panel-instructions';
import { BotPanelMemory } from './bot-panel-memory';
import { BotPanelSoul } from './bot-panel-soul';

/**
 * Who the bot is and what it remembers as two covers, its rules under them.
 * A file opens beside the chat.
 */
export function BotPanelFiles({
  botId,
  onOpenFile,
}: {
  botId: string;
  onOpenFile: (file: BotDocumentName) => void;
}) {
  const { t } = useTranslation();
  const { data: documents, error } = useSuspenseBotDocuments(botId);
  const soul = documents.find((row) => row.name === 'soul');
  const instructions = documents.find((row) => row.name === 'instructions');

  return (
    <>
      <ErrorAlert error={error} fallback={t('bots.chat.file.loadFailed')} />
      <KeepsakeCardGrid className="mb-2">
        {soul ? (
          <BotPanelSoul botId={botId} document={soul} onOpen={() => onOpenFile('soul')} />
        ) : null}
        <BotPanelMemory botId={botId} />
      </KeepsakeCardGrid>
      {instructions ? (
        <BotPanelInstructions
          botId={botId}
          document={instructions}
          onOpen={() => onOpenFile('instructions')}
        />
      ) : null}
    </>
  );
}
