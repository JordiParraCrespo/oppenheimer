import {
  useBotMemoryDream,
  useRequestBotMemoryDream,
  useSuspenseBot,
  useUndoBotMemoryDream,
  useUpdateBot,
} from '@oppenheimer/frontend-consumer/react';
import { useTranslation } from 'react-i18next';

/** How the bot keeps its memory: whether it learns by itself, and tidying what it learned. */
export function useMemoryCare(botId: string) {
  const { t } = useTranslation();
  // A refetch that fails is not drawn here: the chat beside the file reads the same bot and says so.
  const { data: bot } = useSuspenseBot(botId);
  const { data: dream } = useBotMemoryDream(botId);
  const update = useUpdateBot();
  const tidy = useRequestBotMemoryDream();
  const undo = useUndoBotMemoryDream();
  const canUndo = Boolean(dream?.latest && !dream.latest.undoneAt);
  const learning = update.isPending
    ? (update.variables.input.learnAutomatically ?? bot.learnAutomatically)
    : bot.learnAutomatically;
  const failed = [
    { of: update, fallback: t('bots.settings.memory.learnFailed') },
    { of: tidy, fallback: t('bots.settings.memory.dream.requestFailed') },
    { of: undo, fallback: t('bots.settings.memory.dream.undoFailed') },
  ].find(({ of }) => of.error);

  return {
    learning,
    setLearning: (learnAutomatically: boolean) =>
      update.mutate({ id: botId, input: { learnAutomatically } }),
    tidying: tidy.isPending || dream?.pending === true,
    tidy: dream ? () => tidy.mutate(botId) : undefined,
    undoTidy: canUndo ? () => undo.mutate(botId) : undefined,
    failure: failed && {
      error: failed.of.error,
      fallback: failed.fallback,
      dismiss: () => failed.of.reset(),
    },
  };
}
