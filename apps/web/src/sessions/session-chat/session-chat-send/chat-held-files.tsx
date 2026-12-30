import { ComposerFile } from '@oppenheimer/design-system-web';
import { ChatImageGallery } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import type { HeldFile } from '../../hooks/use-held-files';
import { useHeldPictures } from './hooks/use-held-pictures';

/**
 * The files the chat's composer holds for the next message: an image as a
 * thumbnail that opens whole, breathing while it uploads, and any other file
 * as a chip with its name. Each has the cross that takes it off.
 */
export function ChatHeldFiles({
  files,
  sending,
  onRemove,
}: {
  files: readonly HeldFile[];
  sending: boolean;
  onRemove: (id: string) => void;
}) {
  const { t } = useTranslation();
  const pictures = useHeldPictures(files);
  const removeLabel = (name: string) => t('sessions.chat.composer.removeAttachment', { name });
  return (
    <>
      <ChatImageGallery
        size="md"
        images={pictures.map(({ id, file, src }) => ({
          key: id,
          name: file.name || t('common.chat.images.pasted'),
          src,
          pending: sending,
        }))}
        remove={{ label: removeLabel, onRemove }}
      />
      {files
        .filter((held) => !pictures.some(({ id }) => id === held.id))
        .map(({ id, file }) => (
          <ComposerFile
            key={id}
            name={file.name}
            removeLabel={removeLabel(file.name)}
            onRemove={() => onRemove(id)}
          />
        ))}
    </>
  );
}
