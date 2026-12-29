import { ChatMarker, ChatUserMessage } from '@oppenheimer/design-system-web';
import { Paperclip } from '@oppenheimer/design-system-web/icons';
import type { ChatSending } from '@oppenheimer/frontend-consumer';
import { ChatImageGallery, useObjectUrls } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/** A message on its way, its images drawn from the files the reader picked. */
export function SessionChatSent({ sent }: { sent: ChatSending }) {
  const { t } = useTranslation();
  const urls = useObjectUrls(sent.images);
  const named = sent.files - sent.images.length;
  // Faded around the card: its rise ends at full opacity, holding its last frame.
  return (
    <div className="opacity-60">
      <ChatUserMessage
        tone="wash"
        aria-busy
        className="motion-safe:animate-appear"
        time={t('sessions.chat.sending')}
        attachments={
          sent.files > 0 ? (
            <>
              <ChatImageGallery
                images={sent.images.map((file, index) => ({
                  key: `${index}`,
                  name: file.name || t('common.chat.images.pasted'),
                  src: urls[index],
                }))}
              />
              {named > 0 ? (
                <ChatMarker icon={<Paperclip />}>
                  {t('sessions.chat.files', { count: named })}
                </ChatMarker>
              ) : null}
            </>
          ) : undefined
        }
      >
        {sent.text || null}
      </ChatUserMessage>
    </div>
  );
}
