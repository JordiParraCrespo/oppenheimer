import { ChatMarker, ChatUserMessage } from '@oppenheimer/design-system-web';
import { Paperclip } from '@oppenheimer/design-system-web/icons';
import type { SessionChat as Chat } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { useChatSending } from '../hooks/use-session-chat';

/**
 * What the reader sent that the agent's transcript has not shown yet, at the
 * chat's end, each a faded card where its turn will open: the agent writes a
 * prompt down only once it takes it, and the host sends the line on after,
 * so without these a message sent showed nothing for seconds. Every message
 * sent gets one, files alone and one sent into the turn under way too; the
 * turn's own card, or the turn going on, replaces it (`SessionChat.send`).
 */
export function SessionChatSending({ chat }: { chat: Chat }) {
  const { t } = useTranslation();
  const sending = useChatSending(chat);
  // Faded around the card: its rise ends at full opacity, holding its last frame.
  return sending.map((sent) => (
    <div key={sent.id} className="opacity-60">
      <ChatUserMessage
        tone="wash"
        aria-busy
        className="motion-safe:animate-appear"
        time={t('sessions.chat.sending')}
        attachments={
          sent.files > 0 ? (
            <ChatMarker icon={<Paperclip />}>
              {t('sessions.chat.files', { count: sent.files })}
            </ChatMarker>
          ) : undefined
        }
      >
        {sent.text || null}
      </ChatUserMessage>
    </div>
  ));
}
