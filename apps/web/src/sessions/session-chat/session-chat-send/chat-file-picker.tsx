import { SESSION_FILE_ACCEPT } from '@oppenheimer/shared/protocol';
import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';

/** The file dialog behind the composer's paperclip, opened by clicking `ref`. */
export function ChatFilePicker({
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
      accept={SESSION_FILE_ACCEPT}
      className="hidden"
      aria-label={t('sessions.chat.composer.attach')}
      onChange={(event) => {
        const picked = Array.from(event.currentTarget.files ?? []);
        // Cleared so choosing the same file again still fires a change.
        event.currentTarget.value = '';
        onFiles(picked);
      }}
    />
  );
}
