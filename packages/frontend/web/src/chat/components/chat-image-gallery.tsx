import {
  ChatImage,
  ChatImageButton,
  ChatImageRemove,
  ChatImageRetry,
  ChatImageUnavailable,
  ChatImageViewer,
  ChatImageViewerFailed,
  ChatImageViewerImage,
} from '@oppenheimer/design-system-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ChatGalleryImage } from '../lib/chat-images';

/**
 * The images a chat message carries, as tiles that open where they are: a
 * press on one opens it whole in the viewer over the page, and ← and → go
 * through the others of the same message, the way Claude's own chat shows
 * them. An image still loading holds its tile, breathing; one that could
 * not be read says so on it and does not open, or asks for it again where it
 * can (`onRetry`). With `remove`, each tile
 * carries the cross that takes it off, for a composer's images.
 */
export function ChatImageGallery({
  images,
  size = 'lg',
  remove,
}: {
  images: readonly ChatGalleryImage[];
  size?: 'md' | 'lg';
  remove?: { label: (name: string) => string; onRemove: (key: string) => void };
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<number | null>(null);
  const shown = open === null ? undefined : images[open];
  return (
    <>
      {images.map((image, index) => {
        if (image.failed && image.onRetry) {
          return (
            <ChatImageRetry
              key={image.key}
              title={t('common.chat.images.unavailable')}
              aria-label={t('common.chat.images.retry', { name: image.name })}
              onClick={image.onRetry}
            >
              {t('common.retry')}
            </ChatImageRetry>
          );
        }
        if (image.failed && size === 'lg' && !remove) {
          return (
            <ChatImageUnavailable key={image.key}>
              {t('common.chat.images.unavailable')}
            </ChatImageUnavailable>
          );
        }
        const tile = image.src ? (
          <ChatImageButton
            key={image.key}
            label={t('common.chat.images.open', { name: image.name })}
            onClick={() => setOpen(index)}
          >
            <ChatImage src={image.src} alt={image.name} size={size} pending={image.pending} />
          </ChatImageButton>
        ) : (
          <ChatImage
            key={image.key}
            size={size}
            alt={image.failed ? t('common.chat.images.unavailable') : image.name}
            title={image.failed ? t('common.chat.images.unavailable') : image.name}
            pending={!image.failed}
          />
        );
        if (!remove) return tile;
        return (
          <span key={image.key} className="relative inline-flex">
            {tile}
            <ChatImageRemove
              label={remove.label(image.name)}
              onClick={() => remove.onRemove(image.key)}
            />
          </span>
        );
      })}
      <ChatImageViewer
        open={shown !== undefined}
        onOpenChange={(next) => {
          if (!next) setOpen(null);
        }}
        index={open ?? 0}
        count={images.length}
        onIndexChange={setOpen}
        name={shown?.name ?? ''}
        download={shown?.src ? { href: shown.src, filename: shown.name } : undefined}
        labels={{
          close: t('common.close'),
          previous: t('common.chat.images.previous'),
          next: t('common.chat.images.next'),
          download: t('common.chat.images.download'),
          position: (position, count) =>
            t('common.chat.images.position', { position, total: count }),
        }}
      >
        {shown?.failed ? (
          <ChatImageViewerFailed
            retry={shown.onRetry ? { label: t('common.retry'), onClick: shown.onRetry } : undefined}
          >
            {t('common.chat.images.unavailable')}
          </ChatImageViewerFailed>
        ) : (
          <ChatImageViewerImage src={shown?.src} alt={shown?.name ?? ''} />
        )}
      </ChatImageViewer>
    </>
  );
}
