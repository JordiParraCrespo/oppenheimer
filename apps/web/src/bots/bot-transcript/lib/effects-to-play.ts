import type { BotMessageEntity } from '@oppenheimer/frontend-consumer';
import {
  type ChatEffect,
  chatEffectSequence,
  isChatEffect,
} from '@oppenheimer/shared/schemas/chat-effect';
import { Duration } from '@oppenheimer/shared/time';

/**
 * Which effects a chat plays: the finished `play_effect` and `play_effects`
 * calls new enough to. The model only names an effect; its look is the
 * console's (`effect-scenes.ts`, `effect-motion.ts`, `effect-canvas.ts`), and
 * `effect-queue.ts` plays them one at a time.
 */

/** The tool whose finished calls play one effect. */
const PLAY_EFFECT_TOOL = 'play_effect';
/** The tool whose finished calls play a sequence, one effect after another. */
const PLAY_EFFECTS_TOOL = 'play_effects';

/** One effect a call that ended well plays, by an id unique to it within the call. */
interface PlayedEffect {
  callId: string;
  effect: ChatEffect;
}

/**
 * The effects one finished call plays, in order: `play_effect`'s one, or the
 * sequence `play_effects` names, as the tool reads it (`chatEffectSequence`).
 */
function effectsOfCall(name: string, input: Record<string, unknown>): ChatEffect[] {
  if (name === PLAY_EFFECT_TOOL) return isChatEffect(input.effect) ? [input.effect] : [];
  if (name !== PLAY_EFFECTS_TOOL || !Array.isArray(input.effects)) return [];
  return chatEffectSequence(input.effects);
}

/**
 * The effects the messages hold that have finished and not failed, oldest
 * first. A call still running, refused, or naming an effect this console
 * does not know is left out.
 */
function finishedEffects(messages: readonly BotMessageEntity[]): PlayedEffect[] {
  return messages.flatMap((message) =>
    message.steps.flatMap((step) =>
      step.output === null || step.isError
        ? []
        : effectsOfCall(step.name, step.input).map((effect, index) => ({
            callId: index === 0 ? step.callId : `${step.callId}#${index}`,
            effect,
          })),
    ),
  );
}

/**
 * How long before the chat opened a line may have started and still play its
 * effect: a turn whose activity line began shortly before you opened the chat
 * still plays the effect it ends with, while the older history a scroll up
 * reads never plays. A line older than this plays nothing, the safe way to miss.
 */
export const EFFECT_FRESH_MS = Duration.minutes(2).toMilliseconds();

/**
 * What a chat has accounted for since it opened: every call id already seen,
 * when it opened, and whether it has had its first read made since then.
 */
export interface EffectWatch {
  seen: Set<string>;
  openedAt: number;
  settled: boolean;
}

/** One read of the conversation: when its data was read, and whether a newer read is on its way. */
export interface EffectRead {
  at: number;
  fetching: boolean;
}

/**
 * The effects to play now: those finished since the chat was last read, on a
 * line no older than `EFFECT_FRESH_MS` before the chat opened; `watch` is
 * updated in place. Until the chat has a read made after it opened, every
 * finished call is history and none plays: the cache a chat opens on can be
 * older than its first read, and a call that landed while the chat was closed
 * must not play when that read brings it. A call that lands while the first
 * read is on its way is missed, the safe way to miss.
 */
export function effectsToPlay(
  messages: readonly BotMessageEntity[],
  watch: EffectWatch,
  read: EffectRead,
): ChatEffect[] {
  if (!watch.settled) {
    for (const { callId } of finishedEffects(messages)) watch.seen.add(callId);
    watch.settled = read.at >= watch.openedAt && !read.fetching;
    return [];
  }
  const fresh: ChatEffect[] = [];
  const recent = messages.filter(
    (message) => message.createdAt.getTime() >= watch.openedAt - EFFECT_FRESH_MS,
  );
  for (const { callId, effect } of finishedEffects(recent)) {
    if (watch.seen.has(callId)) continue;
    watch.seen.add(callId);
    fresh.push(effect);
  }
  return fresh;
}
