import { useObjectUrls } from '@oppenheimer/frontend-web';
import { useMemo } from 'react';

/** A URL an `img` can show `blob` from, while the caller is mounted (`useObjectUrls`, for one). */
export function useObjectUrl(blob: Blob): string | undefined {
  // One list per blob: `useObjectUrls` makes its URLs again for a list it has not seen.
  const blobs = useMemo(() => [blob], [blob]);
  return useObjectUrls(blobs)[0];
}
