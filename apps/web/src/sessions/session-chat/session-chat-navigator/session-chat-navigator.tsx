import { ChatNavigator } from '@oppenheimer/design-system-web';
import type { SessionChat as Chat } from '@oppenheimer/frontend-consumer';
import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { useChatPrompts } from '../../hooks/use-session-chat';
import { useReadingTurn } from './hooks/use-reading-turn';
import { firstLine } from './lib/chat-messages';
import { SessionChatPreview } from './session-chat-preview';

/**
 * The person's messages as marks in the chat's left margin, one for each the
 * chat holds, drawn or not: pointing at one previews it with the start of its
 * answer, and pressing it goes there (`onJump`). It needs two messages to be
 * worth a strip, and a pane with a margin to stand in: a narrower one (a
 * phone, a chat beside a side pane) has none.
 *
 * It sits inside the chat's scroller, pinned to its top, so a wheel over the
 * marks scrolls the chat. Its height is the scroller's own inside its padding
 * (`cqh`), which `top-0` stands on too.
 */
export function SessionChatNavigator({
  chat,
  scroller,
  atLatest,
  onJump,
}: {
  chat: Chat;
  scroller: RefObject<HTMLElement | null>;
  atLatest: boolean;
  onJump: (turnId: string) => void;
}) {
  const { t } = useTranslation();
  const prompts = useChatPrompts(chat);
  const current = useReadingTurn({ scroller, atLatest, last: prompts.at(-1)?.id ?? null });
  if (prompts.length < 2) return null;
  return (
    <div className="pointer-events-none sticky top-0 z-10 hidden h-0 @4xl:block">
      <div className="absolute left-1 flex h-[100cqh] items-center">
        <ChatNavigator
          className="pointer-events-auto max-h-full"
          label={t('sessions.chat.navigator.label')}
          items={prompts.map(({ id, text }) => ({ id, label: firstLine(text) }))}
          current={current}
          onJump={onJump}
        >
          {(id) => <SessionChatPreview chat={chat} id={id} />}
        </ChatNavigator>
      </div>
    </div>
  );
}
