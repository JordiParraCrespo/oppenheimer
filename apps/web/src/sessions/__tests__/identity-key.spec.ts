import { describe, expect, it } from 'vitest';
import { identityKey } from '../lib/identity-key';

/**
 * The key a terminal is held open under. A regression that compared contents
 * would keep a terminal its stream or chat has changed under; one that ran
 * two parts together would miss a change that moves text between them.
 */
describe('identityKey', () => {
  it('tells objects and functions apart by identity, and knows one again', () => {
    const one = {};
    const run = () => {};
    const first = identityKey(one, run);
    expect(identityKey({}, run)).not.toBe(first);
    expect(identityKey(one, () => {})).not.toBe(first);
    expect(identityKey(one, run)).toBe(first);
  });

  it('keeps the parts apart, by place and by kind', () => {
    expect(identityKey('a', 'b,c')).not.toBe(identityKey('a,b', 'c'));
    expect(identityKey('1')).not.toBe(identityKey(1));
    expect(identityKey('')).not.toBe(identityKey(undefined));
  });
});
