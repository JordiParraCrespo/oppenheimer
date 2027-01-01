import { cn, FloatingChip } from '@oppenheimer/design-system-web';
import { ChevronDown } from '@oppenheimer/design-system-web/icons';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChatPaneContext, ChatPlaceContext } from '../hooks/use-chat-pane';
import { useStickToBottom } from './hooks/use-stick-to-bottom';

/**
 * The chat's scrolling pane: it follows the latest line while you are at the
 * bottom, and when you scroll up to read, a round chevron floats over its
 * foot, just above the composer, to take you back (the Bots frame). Whether
 * you are at the bottom is its state alone: the transcript is its parent's
 * element, so scrolling redraws the button and nothing in the chat. A message
 * you send stays at the foot, over the composer, and the answer grows under
 * it. The transcript reaches the pane through `ChatPaneContext`, and your
 * messages' marks in its margin where you are through `ChatPlaceContext`.
 * A `head` floats over its top: the messages start under it, a jump lands
 * under it (`scroll-pt`), and what scrolls past it fades.
 */
export function BotChatScroller({ head, children }: { head?: ReactNode; children: ReactNode }) {
  const { t } = useTranslation();
  const { scroller, content, jump, atLatest, toLatest } = useStickToBottom();
  return (
    <ChatPaneContext value={scroller}>
      {/* The gutter follows the chat's own width, as the box's does: narrow
          beside a session, the page's 32px on its own. A size container,
          so the marks in the margin stand as tall as the pane. */}
      <div className="@container-[size] relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scroller}
          className={cn(
            // `--chat-lead` is the room over the first message, for its floating bar; the
            // marks stand clear of it too. `--chat-bar-top` keeps a long message's bar under the head.
            'min-h-0 flex-1 overflow-y-auto px-3 pt-(--chat-lead) pb-4 [--chat-lead:--spacing(7)] @2xl:px-8',
            head &&
              'fade-under-head scroll-pt-27.5 [--chat-bar-top:--spacing(27.5)] [--chat-lead:--spacing(29)]',
          )}
        >
          <div ref={content}>
            <ChatPlaceContext value={{ atLatest, jump }}>{children}</ChatPlaceContext>
          </div>
        </div>
        {head}
        {atLatest ? null : (
          <FloatingChip
            variant="round"
            className="absolute bottom-3 left-1/2 -translate-x-1/2"
            aria-label={t('bots.chat.toLatest')}
            title={t('bots.chat.toLatest')}
            onClick={toLatest}
          >
            <ChevronDown aria-hidden />
          </FloatingChip>
        )}
      </div>
    </ChatPaneContext>
  );
}
