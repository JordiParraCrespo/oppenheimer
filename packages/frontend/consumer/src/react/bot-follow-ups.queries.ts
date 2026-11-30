'use client';

import { useQuery } from '@oppenheimer/frontend-core/react';
import type { BotFollowUp } from '../modules/bots/bot.entity';
import { botsKeys } from './bots.keys';
import { useConsumerApp } from './context';

/**
 * What a bot promised to check back on, for the chat's activity panel. It
 * draws a line once it lands and nothing while it loads, so it is not a
 * Suspense read. It hangs under the bot's detail key, which the chat reads
 * again whenever its stream moves.
 */
export function useBotFollowUps(id: string) {
  const app = useConsumerApp();
  return useQuery<BotFollowUp[], Error>({
    queryKey: botsKeys.followUps(id),
    queryFn: () => app.bots.findFollowUps(id),
  });
}
