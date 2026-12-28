import {
  MODEL_PROVIDER_CATALOG,
  type ModelProvider,
} from '@oppenheimer/shared/schemas/model-provider';
import type { ModelProviderKeyTarget } from '../../../../lib/model-provider-key-target';

/** A provider as its row reads it, with the keys it holds in the order a call tries them. */
export interface ModelProviderRowModel {
  provider: ModelProvider;
  configured: boolean;
  keyHint: string | null;
  isDefault: boolean;
  keys: readonly { id: string; keyHint: string; spentAt: Date | null }[];
}

/** Whether a provider connects by signing in to a subscription, not with a key. */
export function signsIn({ provider }: Pick<ModelProviderRowModel, 'provider'>): boolean {
  return MODEL_PROVIDER_CATALOG[provider].auth === 'sign_in';
}

/**
 * A key provider's one key, none for a sign-in or several. It is acted on by
 * its id, never the provider's whole set: a key another tab added meanwhile is
 * not removed unseen.
 */
export function onlyKeyOf(row: ModelProviderRowModel) {
  if (signsIn(row) || row.keys.length !== 1) return null;
  return row.keys[0] ?? null;
}

/** What a provider row's Replace, Add key or Connect opens: its one key replaced in place, else a first one. */
export function editTargetOf(row: ModelProviderRowModel): ModelProviderKeyTarget {
  const { provider } = row;
  const onlyKey = onlyKeyOf(row);
  if (!onlyKey) return { mode: 'put', provider };
  return { mode: 'replace', provider, keyId: onlyKey.id, hint: onlyKey.keyHint };
}
