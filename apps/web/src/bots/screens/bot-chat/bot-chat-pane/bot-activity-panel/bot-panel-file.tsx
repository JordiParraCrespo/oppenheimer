import { ActivityPanelRow } from '@oppenheimer/design-system-web';
import { FileText } from '@oppenheimer/design-system-web/icons';
import type { BotDocumentEntity } from '@oppenheimer/frontend-consumer';
import { useStoredText } from '@oppenheimer/frontend-web';
import type { BotDocumentName } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';
import { DOCUMENT_FILE } from '../../../../lib/document-files';
import { fileDraftId, fileDrafts, unsavedDraft } from '../lib/file-drafts';

const NOTE = {
  soul: 'bots.chat.file.soulNote',
  instructions: 'bots.chat.file.instructionsNote',
} as const satisfies Record<BotDocumentName, string>;

/** One file's row: what it is for and its revision, or that it holds changes nobody saved yet. */
export function BotPanelFile({
  botId,
  document,
  onOpen,
}: {
  botId: string;
  document: BotDocumentEntity;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const kept = useStoredText(fileDrafts, fileDraftId(botId, document.name));
  const unsaved = unsavedDraft(kept, document.content) !== null;

  return (
    <ActivityPanelRow
      opens
      icon={<FileText />}
      note={
        unsaved
          ? t('bots.settings.instructions.unsaved')
          : t(NOTE[document.name], { revision: document.revision })
      }
      onClick={onOpen}
    >
      {DOCUMENT_FILE[document.name]}
    </ActivityPanelRow>
  );
}
