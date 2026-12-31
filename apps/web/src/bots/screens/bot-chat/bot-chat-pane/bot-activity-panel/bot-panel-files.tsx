import { useSuspenseBotDocuments } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import type { OpenFile } from '../../../../lib/document-files';
import { BotPanelInstructions } from './bot-panel-instructions';
import { BotPanelSoul } from './bot-panel-soul';

/**
 * Who the bot is as a cover, first in the panel's grid, and its rules in a row
 * under every cover. A file opens beside the chat.
 */
export function BotPanelFiles({
  botId,
  onOpenFile,
}: {
  botId: string;
  onOpenFile: (file: OpenFile) => void;
}) {
  const { t } = useTranslation();
  const { data: documents, error } = useSuspenseBotDocuments(botId);
  const soul = documents.find((row) => row.name === 'soul');
  const instructions = documents.find((row) => row.name === 'instructions');

  return (
    <>
      {soul ? (
        <BotPanelSoul botId={botId} document={soul} onOpen={() => onOpenFile('soul')} />
      ) : null}
      <div className="order-last col-span-full">
        <ErrorAlert error={error} fallback={t('bots.chat.file.loadFailed')} />
        {instructions ? (
          <BotPanelInstructions
            botId={botId}
            document={instructions}
            onOpen={() => onOpenFile('instructions')}
          />
        ) : null}
      </div>
    </>
  );
}
