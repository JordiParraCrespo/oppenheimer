import {
  useBotGoal,
  useBotLoop,
  useBotWaitingMessages,
} from '@oppenheimer/frontend-consumer/react';
import { type ComposerTop, composerTopOf } from '../lib/composer-top';

/**
 * Which surface sits on the box's top edge (`composerTopOf`), and whether
 * messages wait their turn. The composer needs to know if there is one to
 * shape the box; `BotComposerTop` draws it.
 */
export function useComposerTop(
  botId: string,
  { noKey, command }: { noKey: boolean; command: boolean },
): { top: ComposerTop | null; queued: boolean } {
  const waiting = useBotWaitingMessages(botId).length;
  const { data: goal } = useBotGoal(botId);
  const { data: loop } = useBotLoop(botId);
  return {
    top: composerTopOf({ waiting, noKey, command, goal: Boolean(goal), loop: Boolean(loop) }),
    queued: waiting > 0,
  };
}
