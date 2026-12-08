import type { BotMessageEntity } from '@oppenheimer/frontend-consumer';
import { useEffect, useRef } from 'react';
import {
  createEffectQueue,
  type EffectQueue,
  type EffectRead,
  type EffectWatch,
  effectsToPlay,
  playChatEffect,
} from '@/features/bots/lib/chat-effects';

const reducedMotion = () =>
  globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/**
 * Plays each effect a bot's `play_effect` or `play_effects` call lands while
 * its chat is open, once, over the whole screen (`playChatEffect`), one at a
 * time through a bounded queue (`createEffectQueue`). The calls the chat holds
 * by its first read after it opens, or after it moves to another bot, are
 * history and never play (`effectsToPlay`); nothing plays for a reader who
 * asked the system to reduce motion. Moving to another bot or leaving the
 * chat stops the effect on screen and drops those waiting.
 */
export function useChatEffects(
  botId: string,
  messages: readonly BotMessageEntity[],
  read: EffectRead,
): void {
  const watch = useRef<(EffectWatch & { botId: string }) | null>(null);
  const queue = useRef<EffectQueue | null>(null);
  const { at, fetching } = read;

  // Draws on a canvas outside React, laid over the page for the effects' few seconds each.
  useEffect(() => {
    if (watch.current?.botId !== botId) {
      queue.current?.cancel();
      watch.current = { botId, seen: new Set(), openedAt: Date.now(), settled: false };
    }
    const fresh = effectsToPlay(messages, watch.current, { at, fetching });
    if (fresh.length === 0 || reducedMotion()) return;
    if (!queue.current) {
      queue.current = createEffectQueue({
        play: (effect, onEnd) => playChatEffect(effect, document, onEnd),
        reducedMotion,
        setTimer: (run, ms) => window.setTimeout(run, ms),
        clearTimer: (timer) => window.clearTimeout(timer as number),
      });
    }
    queue.current.add(fresh);
  }, [botId, messages, at, fetching]);

  // The canvases go with the chat: leaving it mid-sequence leaves nothing behind or scheduled.
  useEffect(
    () => () => {
      queue.current?.cancel();
      queue.current = null;
    },
    [],
  );
}
