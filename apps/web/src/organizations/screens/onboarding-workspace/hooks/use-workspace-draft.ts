import { useDebouncedValue } from '@oppenheimer/design-system-web';
import { slugify } from '@oppenheimer/frontend-consumer';
import { CONSUMER_CONFIG } from '@oppenheimer/frontend-consumer/config';
import { useAddressCheck } from '@oppenheimer/frontend-consumer/react';
import { useState } from 'react';

/**
 * The name and the address being written, and whether the address can be had.
 * The address follows the name until it is edited by hand; a `claimedAddress`
 * is permanent, so it follows nothing and is not up for checking (it is
 * already this workspace's, and `check-slug` would call it taken).
 */
export function useWorkspaceDraft(
  provisionedName: string | undefined,
  claimedAddress: string | null,
) {
  // One nullable draft rather than a field each: `null` means "the reader has
  // not typed", so the fields show the provisioned row as soon as it arrives
  // and keep showing what was typed afterwards — no effect, and nothing to
  // re-sync when the query settles.
  const [draft, setDraft] = useState<{ name: string; address: string } | null>(null);
  const [addressEdited, setAddressEdited] = useState(false);

  const name = draft?.name ?? provisionedName ?? '';
  const address = draft?.address ?? claimedAddress ?? slugify(provisionedName ?? '');
  const asked = claimedAddress ? '' : address;
  const debounceMs = CONSUMER_CONFIG.organizations.addressCheckDebounceMs;
  const { status, error } = useAddressCheck(asked, useDebouncedValue(asked, debounceMs));

  return {
    name,
    address,
    status,
    checkFailed: Boolean(error),
    addressReady: Boolean(claimedAddress) || status === 'ok',
    editName: (next: string) =>
      setDraft({ name: next, address: addressEdited || claimedAddress ? address : slugify(next) }),
    editAddress: (next: string) => {
      setAddressEdited(true);
      setDraft({ name, address: slugify(next) });
    },
  };
}
