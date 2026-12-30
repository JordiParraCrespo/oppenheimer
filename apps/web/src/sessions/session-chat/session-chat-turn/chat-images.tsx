import type { ChatTranscriptImage } from '@oppenheimer/frontend-consumer';
import { ChatImageGallery } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { useChatImages } from '../hooks/use-chat-images';

/**
 * Images in a session's chat as tiles that open whole over the page: the
 * ones pasted with a prompt, or the ones a call's result carried, a
 * screenshot the agent read. A tile holds its place while its image comes
 * from the host (`useChatImages`), and asks again when it did not. Each is
 * named after `source`, the file the call read, when there is one, and
 * numbered when there are several.
 */
export function ChatImages({
  images,
  source = null,
}: {
  images: readonly ChatTranscriptImage[];
  source?: string | null;
}) {
  const { t } = useTranslation();
  const { ref, tiles } = useChatImages(images);
  const base = source?.split(/[\\/]/).at(-1) || t('common.chat.images.pasted');
  return (
    <div ref={ref} className="flex flex-wrap [justify-content:inherit] gap-1.5">
      <ChatImageGallery
        images={tiles.map((tile, index) => ({
          ...tile,
          name: tiles.length > 1 ? `${base} (${index + 1})` : base,
        }))}
      />
    </div>
  );
}
