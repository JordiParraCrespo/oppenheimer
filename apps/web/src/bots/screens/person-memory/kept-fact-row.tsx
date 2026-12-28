import { SettingsListRowSkeleton } from '@oppenheimer/design-system-web';
import type { BotMemoryFactEntity } from '@oppenheimer/frontend-consumer';
import { useBot } from '@oppenheimer/frontend-consumer/react';
import { useTranslation } from 'react-i18next';
import { BotFactRow } from '../../bot-fact-row/bot-fact-row';
import { FactRowActionsSkeleton } from '../../components/fact-row-actions-skeleton';

/**
 * A fact about the person on Settings → Memory: the bot's own row, on the
 * bot that keeps it, with that bot's name. The name is read by the bot's id,
 * which the list of bots has usually answered already, a bot past it
 * included; until it has, the row draws its placeholder rather than name a
 * bot it does not know.
 */
export function KeptFactRow({ fact }: { fact: BotMemoryFactEntity }) {
  const { t } = useTranslation();
  const { data: bot, isPending } = useBot(fact.botId);
  const name = bot?.name;
  if (isPending) return <SettingsListRowSkeleton actions={<FactRowActionsSkeleton />} />;
  return <BotFactRow botId={fact.botId} fact={fact} keptBy={name ?? t('settings.memory.aBot')} />;
}
