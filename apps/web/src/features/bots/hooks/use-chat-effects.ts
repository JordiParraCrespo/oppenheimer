import type { BotMessageEntity } from '@oppenheimer/frontend-consumer';
import { useEffect, useRef } from 'react';
import {
  type EffectRead,
  type EffectWatch,
  effectsToPlay,
  playChatEffect,
} from '@/features/bots/lib/chat-effects';

/**
 * Plays each effect a bot's `play_effect` call lands while its chat is open,
 * once, over the whole screen (`playChatEffect`). The calls the chat holds by
 * its first read after it opens, or after it moves to another bot, are
 * history and never play (`effectsToPlay`); nothing plays for a reader who
 * asked the system to reduce motion.
 */
export function useChatEffects(
  botId: string,
  messages: readonly BotMessageEntity[],
  read: EffectRead,
): void {
  const watch = useRef<(EffectWatch & { botId: string }) | null>(null);
  const stops = useRef(new Set<() => void>());
  const { at, fetching } = read;

  // Draws on a canvas outside React, laid over the page for the effect's few seconds.
  useEffect(() => {
    if (watch.current?.botId !== botId) {
      watch.current = { botId, seen: new Set(), openedAt: Date.now(), settled: false };
    }
    const fresh = effectsToPlay(messages, watch.current, { at, fetching });
    if (fresh.length === 0) return;
    if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const playing = stops.current;
    for (const effect of fresh) {
      const stop = playChatEffect(effect, document, () => playing.delete(stop));
      playing.add(stop);
    }
  }, [botId, messages, at, fetching]);

  // The canvases go with the chat: leaving it mid-effect leaves nothing behind.
  useEffect(() => {
    const playing = stops.current;
    return () => {
      for (const stop of playing) stop();
      playing.clear();
    };
  }, []);
}
