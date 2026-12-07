import type { BotMessageEntity } from '@oppenheimer/frontend-consumer';
import { useEffect, useRef } from 'react';
import { effectsToPlay, finishedEffects, playChatEffect } from '@/features/bots/lib/chat-effects';

/**
 * Plays each effect a bot's `play_effect` call lands while its chat is open,
 * once, over the whole screen (`playChatEffect`). The calls already in the
 * chat when it opens, or when it moves to another bot, are history and never
 * play; nothing plays for a reader who asked the system to reduce motion.
 */
export function useChatEffects(botId: string, messages: readonly BotMessageEntity[]): void {
  const state = useRef<{ botId: string; seen: Set<string>; openedAt: number } | null>(null);
  const stops = useRef(new Set<() => void>());

  // Draws on a canvas outside React, laid over the page for the effect's few seconds.
  useEffect(() => {
    if (state.current?.botId !== botId) {
      state.current = {
        botId,
        seen: new Set(finishedEffects(messages).map(({ callId }) => callId)),
        openedAt: Date.now(),
      };
      return;
    }
    const fresh = effectsToPlay(messages, state.current.seen, state.current.openedAt);
    if (fresh.length === 0) return;
    if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    for (const effect of fresh) stops.current.add(playChatEffect(effect, document));
  }, [botId, messages]);

  // The canvases go with the chat: leaving it mid-effect leaves nothing behind.
  useEffect(() => {
    const playing = stops.current;
    return () => {
      for (const stop of playing) stop();
      playing.clear();
    };
  }, []);
}
