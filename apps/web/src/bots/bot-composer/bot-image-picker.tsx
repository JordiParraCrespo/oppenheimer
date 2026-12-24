import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { BOT_IMAGE_ACCEPT } from './bot-composer-image/lib/bot-images';

/** The file dialog behind the composer's paperclip, opened by clicking `ref`. */
export function BotImagePicker({
  ref,
  onFiles,
}: {
  ref: RefObject<HTMLInputElement | null>;
  onFiles: (files: File[]) => void;
}) {
  const { t } = useTranslation();
  return (
    <input
      ref={ref}
      type="file"
      multiple
      accept={BOT_IMAGE_ACCEPT}
      className="hidden"
      aria-label={t('bots.chat.images.attach')}
      onChange={(event) => {
        const picked = Array.from(event.currentTarget.files ?? []);
        // Cleared so choosing the same file again still fires a change.
        event.currentTarget.value = '';
        onFiles(picked);
      }}
    />
  );
}
