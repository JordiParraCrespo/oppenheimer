import type { BotConversationEntity } from '@oppenheimer/frontend-consumer';
import { useEffect, useRef } from 'react';
import { effectsToPlay, finishedEffects, playChatEffect } from '@/features/bots/lib/chat-effects';

/**
 * Plays each effect a bot's `play_effect` call lands while its chat is open,
 * once, over the whole screen (`playChatEffect`). The calls already in the
 * chat when it opens, or when it moves to another bot, are history and never
 * play, nor do those of a turn that ended before it opened, which a cache
 * older than the chat's first read leaves out of that history; nothing plays
 * for a reader who asked the system to reduce motion.
 */
export function useChatEffects(botId: string, conversation: BotConversationEntity): void {
  const state = useRef<{ botId: string; seen: Set<string>; openedAt: number } | null>(null);
  const stops = useRef(new Set<() => void>());

  // Draws on a canvas outside React, laid over the page for the effect's few seconds.
  useEffect(() => {
    if (state.current?.botId !== botId) {
      state.current = {
        botId,
        seen: new Set(finishedEffects(conversation.messages).map(({ callId }) => callId)),
        openedAt: Date.now(),
      };
      return;
    }
    const fresh = effectsToPlay(conversation, state.current.seen, state.current.openedAt);
    if (fresh.length === 0) return;
    if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    for (const effect of fresh) stops.current.add(playChatEffect(effect, document));
  }, [botId, conversation]);

  // The canvases go with the chat: leaving it mid-effect leaves nothing behind.
  useEffect(() => {
    const playing = stops.current;
    return () => {
      for (const stop of playing) stop();
      playing.clear();
    };
  }, []);
}
