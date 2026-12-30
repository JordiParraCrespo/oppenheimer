import type { SessionChat as Chat } from '@oppenheimer/frontend-consumer';
import { ChatMessagesNavigator } from '@oppenheimer/frontend-web';
import type { RefObject } from 'react';
import { useChatPrompts } from '../../hooks/use-session-chat';
import { SessionChatPreview } from './session-chat-preview';

/**
 * A session's messages as marks in the chat's margin, one for each the chat
 * holds, drawn or not. The scroller is the size container, so the strip is as
 * tall as its inside.
 */
export function SessionChatNavigator({
  chat,
  scroller,
  atLatest,
  draw,
  jump,
}: {
  chat: Chat;
  scroller: RefObject<HTMLElement | null>;
  atLatest: boolean;
  draw: (turnId: string) => void;
  jump: (top: number) => void;
}) {
  return (
    <ChatMessagesNavigator
      messages={useChatPrompts(chat)}
      mark="data-turn"
      scroller={scroller}
      atLatest={atLatest}
      draw={draw}
      jump={jump}
      className="left-1 h-[100cqh]"
    >
      {(id) => <SessionChatPreview chat={chat} id={id} />}
    </ChatMessagesNavigator>
  );
}
