'use client';

import { refetchEverythingForNewIdentity, useQuery } from '@oppenheimer/frontend-core/react';
import { skipToken, type UseQueryOptions } from '@tanstack/react-query';
import { CONSUMER_CONFIG } from '../config';
import type { OrganizationEntity } from '../modules/organizations/organization.entity';
import { useConsumerApp } from './context';
import { mutation } from './mutation';

export const organizationsKeys = {
  all: ['organizations'] as const,
  lists: () => [...organizationsKeys.all, 'list'] as const,
  list: () => [...organizationsKeys.lists()] as const,
  slugs: () => [...organizationsKeys.all, 'slug'] as const,
  slug: (slug: string | undefined) => [...organizationsKeys.slugs(), slug] as const,
};

/**
 * Whether a workspace address is free. The onboarding step asks while the
 * reader types, so callers debounce the value they pass.
 *
 * `undefined` means no question yet (an empty or still-changing address), and
 * the query does not fetch (`skipToken`).
 *
 * Deliberately not cached for long: an address is free until somebody takes
 * it, and a stale `true` sends the reader into a create that then fails.
 */
function useCheckSlug(
  slug: string | undefined,
  options?: Omit<UseQueryOptions<boolean, Error>, 'queryKey' | 'queryFn'>,
) {
  const app = useConsumerApp();

  return useQuery({
    queryKey: organizationsKeys.slug(slug),
    queryFn: slug ? () => app.organizations.checkSlug(slug) : skipToken,
    staleTime: 0,
    gcTime: CONSUMER_CONFIG.organizations.slugCheckGcMs,
    retry: false,
    ...options,
  });
}

/** How a workspace address stands: not asked, being checked, free, or somebody's. */
export type AddressStatus = 'idle' | 'checking' | 'ok' | 'taken';

/**
 * The availability verdict for a workspace address: `checking` while the
 * reader types or the check is in flight, then `ok` or `taken` from
 * `POST /organizations/check-slug`. `debounced` is `address` once it has held
 * still (`CONSUMER_CONFIG.organizations.addressCheckDebounceMs`), by the
 * client's own `useDebouncedValue`. Between a keystroke and the request it stays
 * `checking`, never the previous verdict, or Continue gets pressed on a name
 * that is gone. A failed check returns the error, neither `taken` nor an
 * endless `checking`; the caller shows it and keeps Continue disabled.
 */
export function useAddressCheck(
  address: string,
  debounced: string,
): { status: AddressStatus; error: Error | null } {
  const settled = debounced === address;
  // Nothing to ask until the reader stops typing, and nothing to ask about an empty address.
  const { data, isFetching, error } = useCheckSlug(settled && debounced ? debounced : undefined);

  if (!address) return { status: 'idle', error: null };
  if (error && settled) return { status: 'idle', error };
  if (!settled || isFetching || data === undefined) return { status: 'checking', error: null };
  return { status: data ? 'ok' : 'taken', error: null };
}

/** The workspaces the signed-in user belongs to: their personal one, today. */
export function useOrganizations(
  options?: Omit<UseQueryOptions<OrganizationEntity[], Error>, 'queryKey' | 'queryFn'>,
) {
  const app = useConsumerApp();

  return useQuery({
    queryKey: organizationsKeys.list(),
    queryFn: () => app.organizations.findAll(),
    ...options,
  });
}

/** What onboarding step 2 submits: the chosen name and address, over the row it read. */
export interface ClaimPersonalWorkspaceVariables {
  existing: OrganizationEntity | undefined;
  name: string;
  slug: string;
}

/**
 * Claim the personal workspace — name the row sign-up provisioned, or create
 * one for the account that has none.
 *
 * Creating moves the caller, so it refetches everything
 * ({@link refetchEverythingForNewIdentity}): a narrow invalidation would leave a
 * cached "you belong nowhere" and bounce the reader back to onboarding. The
 * reply is seeded into the list first, so even a failed refetch no longer says
 * that. Naming an existing row changes only that row, so it is patched in.
 */
export const useClaimPersonalWorkspace = mutation<
  OrganizationEntity,
  ClaimPersonalWorkspaceVariables
>({
  run: (app, variables) => app.organizations.claimPersonalWorkspace(variables),
  update: async (queryClient, organization, { existing }) => {
    queryClient.setQueryData<OrganizationEntity[]>(organizationsKeys.list(), (current) =>
      current?.some((row) => row.id === organization.id)
        ? current.map((row) => (row.id === organization.id ? organization : row))
        : [...(current ?? []), organization],
    );
    if (!existing) await refetchEverythingForNewIdentity(queryClient);
  },
});
