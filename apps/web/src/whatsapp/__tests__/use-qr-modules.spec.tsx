import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useQrModules } from '../whatsapp-account-row/hooks/use-qr-modules';

/**
 * WhatsApp replaces the pairing code while it is on screen. What breaks this:
 * the older code's modules answering last and taking the newer one's place,
 * so there is no code to scan, or an old code drawn for the new text.
 */

const answers = vi.hoisted(() => new Map<string, (modules: boolean[][]) => void>());
vi.mock('../whatsapp-account-row/lib/qr-encoder', () => ({
  encodeQr: (text: string) => new Promise((resolve) => answers.set(text, resolve)),
}));

afterEach(cleanup);

it('draws the code on screen, whichever is encoded last', async () => {
  const { result, rerender } = renderHook(({ text }) => useQrModules(text), {
    initialProps: { text: 'old' as string | null },
  });
  rerender({ text: 'new' });
  await act(async () => answers.get('new')?.([[true]]));
  await act(async () => answers.get('old')?.([[false]]));
  expect(result.current).toEqual([[true]]);
  rerender({ text: 'newer' });
  expect(result.current).toBeNull();
  rerender({ text: null });
  expect(result.current).toBeNull();
});
