import { describe, expect, it } from 'vitest';
import {
  editTargetOf,
  type ModelProviderRowModel,
  onlyKeyOf,
} from '../screens/model-providers-settings/model-providers/lib/provider-keys';

/**
 * Which key a provider's row acts on. What breaks this: a Replace or Remove
 * that takes the provider's whole set where it holds one key, so a key
 * another tab added meanwhile goes unseen.
 */
const key = (id: string) => ({ id, keyHint: `…${id}`, spentAt: null });
const row = (over: Partial<ModelProviderRowModel>): ModelProviderRowModel => ({
  provider: 'openai',
  configured: true,
  keyHint: null,
  isDefault: false,
  keys: [],
  ...over,
});

describe('a provider row’s key', () => {
  it('replaces the one key it holds, by its id', () => {
    const one = row({ keys: [key('a')] });
    expect(onlyKeyOf(one)?.id).toBe('a');
    expect(editTargetOf(one)).toEqual({
      mode: 'replace',
      provider: 'openai',
      keyId: 'a',
      hint: '…a',
    });
  });

  it.each([
    ['no key', row({})],
    ['several keys', row({ keys: [key('a'), key('b')] })],
    ['a sign-in', row({ provider: 'chatgpt', keys: [key('a')] })],
  ])('names no key of its own with %s', (_, other) => {
    expect(onlyKeyOf(other)).toBeNull();
    expect(editTargetOf(other)).toEqual({ mode: 'put', provider: other.provider });
  });
});
