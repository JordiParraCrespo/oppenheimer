import {
  Button,
  Checkbox,
  EmptyState,
  PillTab,
  PillTabs,
  SearchableFacetSelect,
  SettingsGroup,
} from '@oppenheimer/design-system-web';
import {
  type BotEntity,
  chatsLeftBy,
  type WhatsappAccountEntity,
} from '@oppenheimer/frontend-consumer';
import { useSuspenseWhatsappChats } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import type { WhatsappChatsBy } from '@oppenheimer/shared/schemas/whatsapp';
import { useDeferredValue, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChatSearchField } from '@/features/whatsapp/components/chat-search-field';
import { WhatsappOwnerChatRow } from '@/features/whatsapp/components/whatsapp-owner-chat-row';
import { useChatsFilter } from '@/features/whatsapp/hooks/use-chats-filter';
import { CHAT_TABS, type ChatTab } from '@/features/whatsapp/lib/chats-search';
import { WhatsappChatRow } from '@/features/whatsapp/sections/whatsapp-chat-row';
import { type Ticks, WhatsappChatsBulk } from '@/features/whatsapp/sections/whatsapp-chats-bulk';

/**
 * A number's chats, with who answers each, one page at a time from the API:
 * groups or people, a search, a filter by who answers (with what picking it
 * would leave), the page's rows, each with its own picker, and, once some are
 * ticked, the bar that answers them all at once. The narrowing lives in the
 * address and is the API's to apply and count; the page on screen stays, dimmed,
 * while the next one loads. The ticks live here, and clear when the
 * narrowing changes.
 */
export function WhatsappChats({
  account,
  bots,
}: {
  account: WhatsappAccountEntity;
  bots: readonly BotEntity[];
}) {
  const { t } = useTranslation();
  const { filter, query: asked, setTab, setQuery, setBy, setPage, clear } = useChatsFilter();
  const query = useDeferredValue(asked);
  const { data: page, error } = useSuspenseWhatsappChats(account.id, query);
  const [ticked, setTicked] = useState<Ticks>(new Map());
  const defaultBotName = bots.find((bot) => bot.id === account.answeringBotId)?.name ?? null;
  const onPage = page.rows.flatMap((row) => (row.isOwner ? [] : [row.chatId]));
  const allTicked = onPage.length > 0 && onPage.every((id) => ticked.has(id));
  const { facets } = page;
  const narrowed = Boolean(filter.query.trim()) || filter.by !== 'all';
  const narrow = (apply: () => void) => {
    setTicked(new Map());
    apply();
  };
  const tick = (chatId: string, on: boolean) =>
    setTicked((previous) => {
      const next = new Map(previous);
      if (on) next.set(chatId, Symbol(chatId));
      else next.delete(chatId);
      return next;
    });

  const byOptions: { value: WhatsappChatsBy; label: string }[] = [
    { value: 'all', label: t('settings.whatsapp.chats.byAll') },
    { value: 'answered', label: t('settings.whatsapp.chats.byAnswered') },
    { value: 'none', label: t('settings.whatsapp.chats.none') },
    { value: 'default', label: t('settings.whatsapp.chats.byDefault') },
    ...bots.map((bot) => ({ value: bot.id, label: bot.name })),
  ];

  return (
    <div className="flex flex-col gap-2.5">
      <p className="m-0 px-1 text-sm text-fg-muted">
        {t('settings.whatsapp.chats.summary', {
          answered: facets.answeredCount,
          count: facets.count,
        })}
      </p>
      <ErrorAlert error={error} fallback={t('settings.whatsapp.chats.loadFailed')} />
      <div className="flex flex-wrap items-center gap-2 px-1">
        <PillTabs
          size="sm"
          aria-label={t('settings.whatsapp.chats.tabsLabel')}
          value={filter.tab}
          onValueChange={(tab) => narrow(() => setTab(tab as ChatTab))}
        >
          {CHAT_TABS.map((tab) => (
            <PillTab key={tab} value={tab} count={facets.tabCounts[tab]}>
              {t(`settings.whatsapp.chats.tabs.${tab}`)}
            </PillTab>
          ))}
        </PillTabs>
        <ChatSearchField
          label={t('settings.whatsapp.chats.search')}
          value={filter.query}
          onChange={(words) => narrow(() => setQuery(words))}
        />
        <SearchableFacetSelect
          size="sm"
          label={t('settings.whatsapp.chats.byLabel')}
          value={filter.by}
          onValueChange={(by) => narrow(() => setBy(by as WhatsappChatsBy))}
          options={byOptions.map((option) => ({
            ...option,
            count: chatsLeftBy(facets, option.value),
          }))}
          searchPlaceholder={t('settings.whatsapp.chats.bySearch')}
          emptyText={(words) => t('settings.whatsapp.chats.byNoMatch', { query: words })}
        />
      </div>
      <WhatsappChatsBulk
        accountId={account.id}
        ticked={ticked}
        bots={bots}
        defaultBotName={defaultBotName}
        onAnswered={(answered) =>
          setTicked(
            (current) => new Map([...current].filter(([id, tick]) => answered.get(id) !== tick)),
          )
        }
        onClear={() => setTicked(new Map())}
      />
      <div
        aria-busy={asked !== query || undefined}
        className="flex flex-col gap-2.5 transition-opacity aria-busy:opacity-60"
      >
        {page.total === 0 ? (
          <EmptyState>
            <EmptyState.Header>
              <EmptyState.Title>
                {facets.count === 0
                  ? t('settings.whatsapp.chats.emptyTitle')
                  : t('settings.whatsapp.chats.noMatch')}
              </EmptyState.Title>
              {facets.count === 0 ? (
                <EmptyState.Description>
                  {t('settings.whatsapp.chats.emptyDescription')}
                </EmptyState.Description>
              ) : null}
            </EmptyState.Header>
            {facets.count > 0 && narrowed ? (
              <Button size="sm" variant="secondary" onClick={() => narrow(clear)}>
                {t('settings.whatsapp.chats.clearFilters')}
              </Button>
            ) : null}
          </EmptyState>
        ) : (
          <>
            <SettingsGroup>
              <div className="flex items-center gap-3 py-2 pl-5 text-[12px] text-fg-subtle">
                <Checkbox
                  aria-label={t('settings.whatsapp.chats.selectPage')}
                  checked={allTicked}
                  disabled={onPage.length === 0}
                  onCheckedChange={(checked) =>
                    setTicked((previous) => {
                      const next = new Map(previous);
                      for (const id of onPage) {
                        if (checked !== true) next.delete(id);
                        else if (!next.has(id)) next.set(id, Symbol(id));
                      }
                      return next;
                    })
                  }
                />
                {t('settings.whatsapp.chats.selectPage')}
              </div>
              {page.rows.map((row) =>
                row.isOwner ? (
                  <WhatsappOwnerChatRow
                    key={row.chatId}
                    number={account.ownerNumber ?? row.phone ?? row.chatId}
                    defaultBotName={defaultBotName}
                  />
                ) : (
                  <WhatsappChatRow
                    key={row.chatId}
                    chat={row}
                    bots={bots}
                    defaultBotName={defaultBotName}
                    selected={ticked.has(row.chatId)}
                    onSelect={(on) => tick(row.chatId, on)}
                  />
                ),
              )}
            </SettingsGroup>
            <div className="flex items-center gap-2 px-1 text-sm text-fg-muted">
              <span className="flex-1">
                {t('settings.whatsapp.chats.range', {
                  from: (page.page - 1) * page.limit + 1,
                  to: (page.page - 1) * page.limit + page.rows.length,
                  count: page.total,
                })}
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={page.page <= 1}
                onClick={() => setPage(page.page - 1)}
              >
                {t('settings.whatsapp.chats.previous')}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={page.page >= page.pages}
                onClick={() => setPage(page.page + 1)}
              >
                {t('settings.whatsapp.chats.next')}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
