import {
  useRemoveModelProviderKey,
  useRemoveModelProviderKeyById,
} from '@oppenheimer/frontend-consumer/react';
import { type ModelProviderRowModel, onlyKeyOf } from '../lib/provider-keys';

/**
 * Taking keys away: a provider's row removes its one key by id, or all it
 * holds when it has none to name (a sign-in), and each row under a provider
 * with several removes its own. `whole` and `one` are those two writes, each
 * with the failure it leaves on screen.
 */
export function useRemoveKey() {
  const whole = useRemoveModelProviderKey();
  const one = useRemoveModelProviderKeyById();
  const isRemovingKey = (keyId: string) => one.isPending && one.variables?.keyId === keyId;

  return {
    whole,
    one,
    isRemovingKey,
    isRemoving: (row: ModelProviderRowModel) => {
      const onlyKey = onlyKeyOf(row);
      if (onlyKey) return isRemovingKey(onlyKey.id);
      return whole.isPending && whole.variables === row.provider;
    },
    remove: (row: ModelProviderRowModel) => {
      const onlyKey = onlyKeyOf(row);
      if (onlyKey) one.mutate({ provider: row.provider, keyId: onlyKey.id });
      else whole.mutate(row.provider);
    },
  };
}
