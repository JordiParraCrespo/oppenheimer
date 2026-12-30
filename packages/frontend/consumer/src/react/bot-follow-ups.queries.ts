'use client';

import { useQuery } from '@oppenheimer/frontend-core/react';
import type { BotFollowUpPage, BotFollowUpsQuery } from '../modules/bots/bot.entity';
import { botsKeys } from './bots.keys';
import { useConsumerApp } from './context';

/**
 * The newest of what a bot promised to check back on, in the status the
 * query names, and how many it has in that status: the chat's activity panel
 * asks for the few active ones it draws. It draws a line once it lands and
 * nothing while it loads, so it is not a Suspense read. It hangs under the
 * bot's follow-ups key, which the chat reads again whenever its stream moves.
 */
export function useBotFollowUps(id: string, query: BotFollowUpsQuery) {
  const app = useConsumerApp();
  return useQuery<BotFollowUpPage, Error>({
    queryKey: botsKeys.followUpsOf(id, query),
    queryFn: () => app.bots.findFollowUps(id, query),
  });
}
