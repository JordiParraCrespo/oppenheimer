import { memoryScopeOf, memoryTierOf } from '../domain/memory/memory-fact-place.policy';

/**
 * A row written by a newer version, or by hand, still loads. A fact read as
 * the person's when it is not would be told to every bot they have.
 */
it.each([
  ['profile', 'profile'],
  ['log', 'log'],
  ['', 'profile'],
])('reads the tier %o as %s', (stored, tier) => {
  expect(memoryTierOf(stored)).toBe(tier);
});

it.each([
  ['bot', 'bot'],
  ['person', 'person'],
  ['everyone', 'bot'],
])('reads the scope %o as %s', (stored, scope) => {
  expect(memoryScopeOf(stored)).toBe(scope);
});
