import { FloatingChip } from '@oppenheimer/design-system-web';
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
 */
export function BotChatScroller({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { scroller, content, jump, atLatest, toLatest } = useStickToBottom();
  return (
    <ChatPaneContext value={scroller}>
      {/* The gutter follows the chat's own width, as the box's does: narrow
          beside a session, the page's 32px on its own. A size container,
          so the marks in the margin stand as tall as the pane. */}
      <div className="@container-[size] relative flex min-h-0 flex-1 flex-col">
        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-3 pt-6 pb-10 @2xl:px-8">
          <div ref={content}>
            <ChatPlaceContext value={{ atLatest, jump }}>{children}</ChatPlaceContext>
          </div>
        </div>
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
