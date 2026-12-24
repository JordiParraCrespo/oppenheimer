import { SettingsTitle } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import type { BotDocumentName } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';
import { BotDocuments } from './bot-documents/bot-documents';
import { BotDocumentsSkeleton } from './bot-documents/bot-documents-skeleton';

/** `/bots/$botId/settings/instructions`: the two files the bot reads before every message. */
export function BotInstructionsScreen({
  botId,
  file,
}: {
  botId: string;
  /** The file it opens on; `INSTRUCTIONS.md` when the address names none. */
  file?: BotDocumentName;
}) {
  const { t } = useTranslation();

  return (
    <>
      <SettingsTitle title={t('bots.settings.instructions.title')} />
      <QueryState>
        <QueryState.Pending>
          <BotDocumentsSkeleton />
        </QueryState.Pending>
        <QueryState.Error fallback={t('bots.settings.instructions.loadFailed')} />
        <QueryState.Data>
          <BotDocuments botId={botId} initialFile={file} />
        </QueryState.Data>
      </QueryState>
    </>
  );
}
