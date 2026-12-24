import { Button } from '@oppenheimer/design-system-web';
import type { BotEntity, WhatsappChatAnswer } from '@oppenheimer/frontend-consumer';
import { useRouteWhatsappChats } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChatAnswerPicker } from '@/features/whatsapp/components/chat-answer-picker';
import { answerOf } from '@/features/whatsapp/lib/chat-filter';

/**
 * The ticked chats, each with the tick that chose it: a chat unticked and
 * ticked again while a bulk answer is on its way is a new choice, which that
 * answer's success leaves alone.
 */
export type Ticks = ReadonlyMap<string, symbol>;

/**
 * What to do with the ticked chats: answer them all with one bot (or the
 * number's default), or stop answering them. On success the ticks it was sent
 * for clear; on a failure they stay, with why. Mounted with nothing ticked
 * too, drawing no bar: the ticks can go before the write settles, and its
 * failure is still said and the next one still waits for it.
 */
export function WhatsappChatsBulk({
  accountId,
  ticked,
  bots,
  defaultBotName,
  onAnswered,
  onClear,
}: {
  accountId: string;
  ticked: Ticks;
  bots: readonly BotEntity[];
  defaultBotName: string | null;
  onAnswered: (submitted: Ticks) => void;
  onClear: () => void;
}) {
  const { t } = useTranslation();
  const [answer, setAnswer] = useState('default');
  const submitted = useRef<Ticks>(ticked);
  const route = useRouteWhatsappChats({ onSuccess: () => onAnswered(submitted.current) });
  const send = (chosen: WhatsappChatAnswer) => {
    submitted.current = ticked;
    route.mutate({ accountId, chatIds: [...ticked.keys()], answer: chosen });
  };
  const failure = (
    <ErrorAlert
      error={route.error}
      fallback={t('settings.whatsapp.chats.routeFailed')}
      onDismiss={route.reset}
    />
  );

  if (ticked.size === 0) {
    // The next selection starts from the default, not from the last one's bot.
    if (answer !== 'default') setAnswer('default');
    return failure;
  }

  return (
    <section
      aria-label={t('settings.whatsapp.chats.bulkLabel')}
      className="flex flex-wrap items-center gap-2 rounded-lg border border-border-subtle bg-surface-card px-3 py-2"
    >
      <span className="text-sm font-medium text-fg">
        {t('settings.whatsapp.chats.selected', { count: ticked.size })}
      </span>
      <span className="text-sm text-fg-muted">{t('settings.whatsapp.chats.answerWith')}</span>
      <ChatAnswerPicker
        label={t('settings.whatsapp.chats.answerWith')}
        value={answer}
        bots={bots}
        defaultBotName={defaultBotName}
        withNone={false}
        disabled={route.isPending}
        onChange={setAnswer}
      />
      <Button
        size="sm"
        variant="primary"
        pending={route.isPending && route.variables?.answer.kind !== 'none'}
        disabled={route.isPending}
        onClick={() => send(answerOf(answer))}
      >
        {t('settings.whatsapp.chats.apply')}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        pending={route.isPending && route.variables?.answer.kind === 'none'}
        disabled={route.isPending}
        onClick={() => send({ kind: 'none' })}
      >
        {t('settings.whatsapp.chats.stop')}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={route.isPending}
        onClick={() => {
          route.reset();
          onClear();
        }}
      >
        {t('settings.whatsapp.chats.clear')}
      </Button>
      {failure}
    </section>
  );
}
