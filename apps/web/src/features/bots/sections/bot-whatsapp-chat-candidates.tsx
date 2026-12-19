import { Checkbox } from '@oppenheimer/design-system-web';
import type { BotEntity, WhatsappChatRouteEntity } from '@oppenheimer/frontend-consumer';
import { useSuspenseWhatsappChats } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import type { WhatsappChatTab } from '@oppenheimer/shared/schemas/whatsapp';
import { useTranslation } from 'react-i18next';
import { useWhatsappChatCandidatesQuery } from '@/features/bots/hooks/use-whatsapp-chat-candidates';

/**
 * The chats of one number Add chats offers: the tab's, matching the words,
 * as the API found them, less those this bot already answers and the
 * reader's own chat, each with a tick and who answers it now. Past the first
 * hundred it says to search for the rest.
 */
export function BotWhatsappChatCandidates({
  botId,
  accountId,
  tab,
  query: words,
  bots,
  defaultBotId,
  picked,
  onPick,
}: {
  botId: string;
  accountId: string;
  tab: WhatsappChatTab;
  query: string;
  bots: readonly BotEntity[];
  defaultBotId: string | null;
  picked: ReadonlySet<string>;
  onPick: (chatId: string, on: boolean) => void;
}) {
  const { t } = useTranslation();
  const { query, loading } = useWhatsappChatCandidatesQuery(tab, words);
  const { data: page, error } = useSuspenseWhatsappChats(accountId, query);
  const names = new Map(bots.map((bot) => [bot.id, bot.name]));
  const candidates = page.rows.filter(
    (chat) => !chat.isOwner && !(chat.answer.kind === 'bot' && chat.answer.botId === botId),
  );
  const nowAnswering = (chat: WhatsappChatRouteEntity) => {
    const answer = chat.answer;
    if (answer.kind === 'bot')
      return names.get(answer.botId) ?? t('bots.settings.gateways.anotherBot');
    if (answer.kind === 'default' && defaultBotId) {
      return t('bots.settings.gateways.nowDefault', { bot: names.get(defaultBotId) ?? '' });
    }
    return t('bots.settings.gateways.nowNone');
  };

  return (
    <div
      aria-busy={loading || undefined}
      className="flex flex-col gap-2 transition-opacity aria-busy:opacity-60"
    >
      <ErrorAlert error={error} fallback={t('bots.settings.gateways.chatsFailed')} />
      <ul className="m-0 flex list-none flex-col p-0">
        {candidates.map((chat) => (
          <li key={chat.chatId} className="flex items-center gap-3 py-2">
            <Checkbox
              aria-label={chat.title}
              checked={picked.has(chat.chatId)}
              onCheckedChange={(checked) => onPick(chat.chatId, checked === true)}
            />
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm text-fg">{chat.title}</span>
              <span className="text-[12px] text-fg-subtle">
                {t('bots.settings.gateways.now', { who: nowAnswering(chat) })}
              </span>
            </span>
          </li>
        ))}
        {candidates.length === 0 ? (
          <li className="py-2 text-sm text-fg-muted">{t('bots.settings.gateways.noCandidates')}</li>
        ) : null}
      </ul>
      {page.total > page.rows.length ? (
        <p className="m-0 text-sm text-fg-muted">
          {t('bots.settings.gateways.firstOnly', { shown: page.rows.length, total: page.total })}
        </p>
      ) : null}
    </div>
  );
}
