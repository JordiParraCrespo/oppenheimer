import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  PillTab,
  PillTabs,
} from '@oppenheimer/design-system-web';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { useRouteWhatsappChats } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, QueryState } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BotWhatsappChatCandidatesSkeleton } from '@/features/bots/components/bot-whatsapp-chat-candidates-skeleton';
import { BotWhatsappChatSearch } from '@/features/bots/components/bot-whatsapp-chat-search';
import { BotWhatsappChatCandidates } from '@/features/bots/sections/bot-whatsapp-chat-candidates';

type Tab = 'group' | 'person';

/**
 * Picks chats of one number for this bot to answer: groups or people, a
 * search the API answers, and a tick per chat, each saying who answers it
 * now, since adding it moves it here from them. Ticks stay while the tab or
 * the words change, so chats can be gathered from several searches. Owns its
 * write; closes on success.
 */
export function AddBotWhatsappChatsDialog({
  botId,
  accountId,
  bots,
  defaultBotId,
  onClose,
}: {
  botId: string;
  accountId: string;
  bots: readonly BotEntity[];
  defaultBotId: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>('group');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const route = useRouteWhatsappChats({ onSuccess: onClose });
  const toggle = (chatId: string, on: boolean) =>
    setPicked((previous) => {
      const next = new Set(previous);
      if (on) next.add(chatId);
      else next.delete(chatId);
      return next;
    });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="form" closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>{t('bots.settings.gateways.addTitle')}</DialogTitle>
          <DialogDescription>{t('bots.settings.gateways.addDescription')}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <PillTabs
                size="sm"
                aria-label={t('bots.settings.gateways.tabsLabel')}
                value={tab}
                onValueChange={(next) => setTab(next as Tab)}
              >
                <PillTab value="group">{t('bots.settings.gateways.groups')}</PillTab>
                <PillTab value="person">{t('bots.settings.gateways.people')}</PillTab>
              </PillTabs>
              <BotWhatsappChatSearch
                value={query}
                onChange={setQuery}
                label={t('bots.settings.gateways.search')}
              />
            </div>
            <QueryState>
              <QueryState.Pending>
                <BotWhatsappChatCandidatesSkeleton />
              </QueryState.Pending>
              <QueryState.Error fallback={t('bots.settings.gateways.chatsFailed')} />
              <QueryState.Data>
                <BotWhatsappChatCandidates
                  botId={botId}
                  accountId={accountId}
                  tab={tab}
                  query={query}
                  bots={bots}
                  defaultBotId={defaultBotId}
                  picked={picked}
                  onPick={toggle}
                />
              </QueryState.Data>
            </QueryState>
            <ErrorAlert
              error={route.error}
              fallback={t('bots.settings.gateways.routeFailed')}
              onDismiss={route.reset}
            />
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={picked.size === 0}
            pending={route.isPending}
            onClick={() =>
              route.mutate({ accountId, chatIds: [...picked], answer: { kind: 'bot', botId } })
            }
          >
            {picked.size === 0
              ? t('bots.settings.gateways.add')
              : t('bots.settings.gateways.addCount', { count: picked.size })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
