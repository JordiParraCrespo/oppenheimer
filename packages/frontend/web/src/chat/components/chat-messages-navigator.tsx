import { ChatNavigator, cn } from '@oppenheimer/design-system-web';
import type { ReactNode, RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { useJumpToMessage } from '../hooks/use-jump-to-message';
import { useReadingMessage } from '../hooks/use-reading-message';
import { firstLine } from '../lib/message-preview';

/**
 * The person's messages as marks in a chat's left margin, for a session's
 * chat and a bot's: pointing at one opens its card (`children`, a
 * `ChatMessagePreview`), and pressing it goes there. It needs two messages to
 * be worth a strip, and a pane with a margin to stand in: a narrower one (a
 * phone, a chat beside a side pane) has none.
 *
 * It goes first inside the chat's scroller, pinned to its top, so a wheel
 * over the marks scrolls the chat. `className` places the strip in the
 * margin and gives it its height, off the pane's own (`cqh`): the chat knows
 * its gutters.
 */
export function ChatMessagesNavigator({
  messages,
  mark,
  scroller,
  atLatest,
  draw,
  jump,
  className,
  children,
}: {
  /** Every message of the person's the chat holds, drawn or not, oldest first. */
  messages: readonly { id: string; text: string }[];
  /** The attribute that holds a drawn message's id (`data-turn`). */
  mark: string;
  scroller: RefObject<HTMLElement | null>;
  atLatest: boolean;
  /** Draws a message the chat holds but does not show yet. */
  draw?: (id: string) => void;
  /** `useStickToBottom`'s. */
  jump: (top: number) => void;
  className: string;
  children: (id: string) => ReactNode;
}) {
  const { t } = useTranslation();
  const last = messages.at(-1)?.id ?? null;
  const current = useReadingMessage({ scroller, mark, atLatest, last });
  const jumpTo = useJumpToMessage({ scroller, mark, draw, jump });
  if (messages.length < 2) return null;
  return (
    <div className="pointer-events-none sticky top-0 z-10 hidden h-0 @4xl:block">
      <div className={cn('absolute flex items-center', className)}>
        <ChatNavigator
          className="pointer-events-auto max-h-full"
          label={t('common.chat.navigator.label')}
          items={messages.map(({ id, text }) => ({ id, label: firstLine(text) }))}
          current={current}
          onJump={jumpTo}
        >
          {children}
        </ChatNavigator>
      </div>
    </div>
  );
}
