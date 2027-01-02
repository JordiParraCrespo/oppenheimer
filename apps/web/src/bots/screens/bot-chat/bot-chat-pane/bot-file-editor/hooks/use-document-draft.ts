import type { BotDocumentEntity } from '@oppenheimer/frontend-consumer';
import { useBotDocumentSave, useReloadBotDocuments } from '@oppenheimer/frontend-consumer/react';
import { fileDraftId } from '../../lib/file-drafts';
import { useFileDraft } from './use-file-draft';

/** The draft of one of the bot's two documents, saved as the next revision of it. */
export function useDocumentDraft(botId: string, document: BotDocumentEntity) {
  const { name } = document;
  const { save, saving } = useBotDocumentSave(botId, name);
  const reload = useReloadBotDocuments();
  return useFileDraft({
    id: fileDraftId(botId, name),
    read: document,
    saving,
    error: save.error,
    dismissError: save.reset,
    send: async ({ content, base }) => ({
      file: await save.mutateAsync({ id: botId, name, input: { content, baseRevision: base } }),
    }),
    readAgain: () => reload(botId, { throwOnError: true }),
  });
}
