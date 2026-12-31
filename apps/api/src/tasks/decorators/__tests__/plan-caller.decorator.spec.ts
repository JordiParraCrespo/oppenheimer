import type { UserId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { credentialWith } from '../../../workspace-events/__tests__/credentials.spec-support';
import { planCallerOf } from '../plan-caller.decorator';

const user = { id: testId<UserId>('user-1') };

// What breaks these: a change to Plan filed under nobody, or an agent's change
// shown as made by the person whose token it holds.
describe('planCallerOf', () => {
  it('names the signed-in user as the actor, and a person as the origin', () => {
    expect(planCallerOf({ user })).toEqual({
      actor: { type: 'user', userId: 'user-1' },
      origin: 'person',
    });
  });

  it('names an agent as the origin of a request made with a credential', () => {
    expect(planCallerOf({ user, scopeContext: credentialWith('tasks:write') })).toEqual({
      actor: { type: 'user', userId: 'user-1' },
      origin: 'agent',
    });
  });
});
