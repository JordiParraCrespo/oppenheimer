import { useObjectUrls } from '@oppenheimer/frontend-web';
import { useMemo } from 'react';
import type { HeldFile } from '../../../hooks/use-held-files';
import { isPictureFile } from '../../../lib/session-files';

/** The images among the held files, each with a URL an `img` can show it from. */
export function useHeldPictures(
  files: readonly HeldFile[],
): (HeldFile & { src: string | undefined })[] {
  // One list for as long as the files are: `useObjectUrls` makes its URLs again for a new one.
  const pictures = useMemo(() => files.filter(({ file }) => isPictureFile(file)), [files]);
  const urls = useObjectUrls(useMemo(() => pictures.map(({ file }) => file), [pictures]));
  return pictures.map((picture, index) => ({ ...picture, src: urls[index] }));
}
