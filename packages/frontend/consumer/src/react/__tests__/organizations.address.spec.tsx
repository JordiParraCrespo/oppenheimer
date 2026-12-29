import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import { useAddressCheck } from '../organizations.queries';
import { fakeKernel } from './fake-kernel';

/**
 * Continue in onboarding is pressed on this verdict, in the console and on
 * the phone. What breaks this: the last address's `ok` shown for the one
 * being typed, or a check that failed read as free or as still checking.
 */
function setup(checkSlug: (slug: string) => Promise<boolean>) {
  const app = fakeKernel({ [TOKENS.OrganizationsService]: { checkSlug } });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
    </QueryClientProvider>
  );
  return renderHook(({ address, debounced }) => useAddressCheck(address, debounced).status, {
    wrapper,
    initialProps: { address: 'acme', debounced: 'acme' },
  });
}

describe('useAddressCheck', () => {
  it('checks again while a new address is typed, and asks once it holds still', async () => {
    const checkSlug = vi.fn(async (slug: string) => slug === 'acme');
    const { result, rerender } = setup(checkSlug);
    await waitFor(() => expect(result.current).toBe('ok'));

    rerender({ address: 'acme-2', debounced: 'acme' });
    expect(result.current).toBe('checking');
    expect(checkSlug).toHaveBeenCalledTimes(1);

    rerender({ address: 'acme-2', debounced: 'acme-2' });
    await waitFor(() => expect(result.current).toBe('taken'));

    rerender({ address: '', debounced: 'acme-2' });
    expect(result.current).toBe('idle');
  });

  it('gives no verdict on a check that failed', async () => {
    const { result } = setup(() => Promise.reject(new Error('offline')));
    expect(result.current).toBe('checking');
    await waitFor(() => expect(result.current).toBe('idle'));
  });
});
