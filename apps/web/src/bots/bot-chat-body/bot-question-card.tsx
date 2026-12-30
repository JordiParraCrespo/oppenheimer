import { Button } from '@oppenheimer/design-system-web';
import {
  useAnswerBotQuestion,
  useBotPendingQuestion,
  useDismissBotQuestion,
} from '@oppenheimer/frontend-consumer/react';
import { ChatQuestionPicker, ErrorAlert } from '@oppenheimer/frontend-web';
import { BOT_QUESTION_ANSWER_MAX } from '@oppenheimer/shared/schemas/bot';
import { useTranslation } from 'react-i18next';

/** Whether a request landed; why it did not is the mutation's `error`, drawn under the card. */
const landed = (request: Promise<unknown>) =>
  request.then(
    () => true,
    () => false,
  );

/**
 * The questions a bot stopped on (`ask_user`), a card of their own beside
 * the approval card, answered above the composer one at a time with the
 * same picker a session's questions use. Send answers sends them all at once
 * and Dismiss declines; either way the card goes and the bot carries on in
 * the chat. What is picked and written is kept until one of the two lands, so
 * leaving the chat loses none of it, and an answer that could not be sent
 * leaves the picker as it was, beside the error. It draws nothing while
 * no card waits, and says so when it could not ask whether one does.
 */
export function BotQuestionCard({ botId }: { botId: string }) {
  const { t } = useTranslation();
  const { data: card, refetch, error, isFetching } = useBotPendingQuestion(botId);
  // A card someone else settled (a second tab, a new message) is read again.
  const settled = { onError: () => void refetch() };
  const answer = useAnswerBotQuestion(settled);
  const dismiss = useDismissBotQuestion(settled);

  // The bot may be waiting on questions the console could not read: say so, never draw nothing.
  if (!card && error) {
    return (
      <ErrorAlert
        error={error}
        fallback={t('bots.chat.question.loadFailed')}
        action={
          <Button size="sm" variant="outline" disabled={isFetching} onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  if (!card) return null;
  const failed = answer.error ?? dismiss.error;
  return (
    <div className="flex flex-col gap-2">
      <ChatQuestionPicker
        key={card.id}
        card={{ chatId: botId, cardId: card.id }}
        questions={card.questions}
        answerMax={BOT_QUESTION_ANSWER_MAX}
        onAnswer={(answers) =>
          landed(
            answer.mutateAsync({
              id: botId,
              questionId: card.id,
              answers: answers.map(({ picks, other }) => ({ picks: [...picks], other })),
            }),
          )
        }
        onDismiss={() => landed(dismiss.mutateAsync({ id: botId, questionId: card.id }))}
      />
      <ErrorAlert
        error={failed}
        fallback={t('bots.chat.question.failed')}
        onDismiss={() => {
          answer.reset();
          dismiss.reset();
        }}
      />
    </div>
  );
}
