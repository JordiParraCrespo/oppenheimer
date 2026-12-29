import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useObjectUrls } from './use-object-urls';

/** Breaks if an image outlives its bytes (a revoked URL on screen) or the bytes outlive the image. */

const live = new Set<string>();
let made = 0;

beforeEach(() => {
  vi.stubGlobal(
    'URL',
    Object.assign(URL, {
      createObjectURL: () => {
        const url = `blob:${++made}`;
        live.add(url);
        return url;
      },
      revokeObjectURL: (url: string) => live.delete(url),
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

it('shows only live URLs, in order, as blobs arrive, and lets every one go at the end', () => {
  const [first, second] = [new Blob(['1']), new Blob(['2'])];
  const { result, rerender, unmount } = renderHook(({ blobs }) => useObjectUrls(blobs), {
    initialProps: { blobs: [undefined, second] as (Blob | undefined)[] },
  });
  expect(result.current[0]).toBeUndefined();
  expect(live).toEqual(new Set([result.current[1]]));

  rerender({ blobs: [first, second] });
  expect(result.current).toHaveLength(2);
  expect(live).toEqual(new Set(result.current));

  unmount();
  expect(live.size).toBe(0);
});
