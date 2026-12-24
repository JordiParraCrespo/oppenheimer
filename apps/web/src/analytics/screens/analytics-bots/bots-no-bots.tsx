import { Button, EmptyState } from '@oppenheimer/design-system-web';
import { Bot } from '@oppenheimer/design-system-web/icons';
import { useCreateBot } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { botChatDestination } from '@/lib/nav';

/** Before the first bot: what bots are for, and New bot, which opens the new bot's chat. */
export function BotsNoBots() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const create = useCreateBot({
    onSuccess: (bot) => {
      const { to, params } = botChatDestination(undefined, bot.id);
      void navigate({ to, params });
    },
  });
  return (
    <EmptyState>
      <EmptyState.Header>
        <EmptyState.Media variant="icon">
          <Bot />
        </EmptyState.Media>
        <EmptyState.Title>{t('analytics.bots.noBots.title')}</EmptyState.Title>
        <EmptyState.Description>{t('analytics.bots.noBots.description')}</EmptyState.Description>
      </EmptyState.Header>
      <EmptyState.Content>
        <Button
          variant="primary"
          pending={create.isPending}
          pendingLabel={t('analytics.bots.noBots.creating')}
          onClick={() => create.mutate(undefined)}
        >
          {t('analytics.bots.noBots.create')}
        </Button>
        <ErrorAlert error={create.error} fallback={t('analytics.bots.noBots.createFailed')} />
      </EmptyState.Content>
    </EmptyState>
  );
}
