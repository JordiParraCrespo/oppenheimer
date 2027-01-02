import type { UserId } from '@oppenheimer/shared';
import { expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { wasAcceptedBy } from '../domain/invitation-answer.policy';

// Breaks if a pending invitation, or somebody else's, is taken for one that
// this person accepted: the replay would grant a role without an acceptance.
it.each([
  ['accepted', 'ada@x.com', true],
  ['accepted', 'ADA@x.com', true],
  ['accepted', 'bob@x.com', false],
  ['pending', 'ada@x.com', false],
])('an invitation %s and sent to %s was accepted by ada@x.com: %s', (status, email, expected) => {
  const caller = { id: testId<UserId>('ada'), email: 'ada@x.com' };
  expect(wasAcceptedBy({ status, email }, caller)).toBe(expected);
});
