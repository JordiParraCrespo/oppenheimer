import type { MascotMood } from '@oppenheimer/design-system-web';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import {
  useBotWaitingOnYou,
  useBotWorking,
  useHostPresence,
} from '@oppenheimer/frontend-consumer/react';

export type BotPresence = 'working' | 'connected' | 'offline';

/**
 * What a bot whose character moves is up to: `presence`, in words, is whether it is
 * working or, at rest, whether the host it runs on is connected (`null` for a
 * bot with no host of its own, which has no connection to report, and before
 * that is known); `mood` is what its character acts out, asking for you first.
 */
export function useBotPresence(bot: Pick<BotEntity, 'id' | 'homeHostId'>): {
  presence: BotPresence | null;
  mood: MascotMood;
} {
  const working = useBotWorking(bot.id);
  const waiting = useBotWaitingOnYou(bot.id);
  const { data: online } = useHostPresence({
    enabled: bot.homeHostId !== null,
    select: (hosts) => hosts.find((host) => host.id === bot.homeHostId)?.online ?? null,
  });
  const presence = presenceOf(working, online);
  return { presence, mood: moodOf(presence, waiting) };
}

function presenceOf(working: boolean, online: boolean | null | undefined): BotPresence | null {
  if (working) return 'working';
  if (online === null || online === undefined) return null;
  return online ? 'connected' : 'offline';
}

function moodOf(presence: BotPresence | null, waiting: boolean): MascotMood {
  if (waiting) return 'needs';
  if (presence === 'working') return 'working';
  return presence === 'offline' ? 'asleep' : 'idle';
}
