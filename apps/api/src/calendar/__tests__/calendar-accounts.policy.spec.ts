import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import {
  canConnectAnotherAccount,
  heldAccountOf,
  nextColorIndex,
} from '../domain/calendar-accounts.policy';
import { CalendarConnectionEntity } from '../domain/calendar-connection.entity';

/**
 * A person's accounts and their colours. What breaks if this regresses: a
 * sixth account is let in, or removing an account moves another's colour
 * (or gives a new one a colour already on the month).
 */
describe('calendar accounts policy', () => {
  it('lets a person connect up to five accounts', () => {
    expect(canConnectAnotherAccount(4)).toBe(true);
    expect(canConnectAnotherAccount(5)).toBe(false);
  });

  it('gives a new account the lowest colour no other holds, the one a removed account freed', () => {
    expect(nextColorIndex([])).toBe(0);
    expect(nextColorIndex([0, 1, 2])).toBe(3);
    expect(nextColorIndex([0, 2, 3])).toBe(1);
    expect(nextColorIndex([0, 1, 2, 3, 4])).toBeNull();
  });

  // What breaks this: a reconnect that writes the grant on the row kept without
  // a subject while another row is the account Google names.
  it('finds the account Google names before one kept by its address alone', () => {
    const held = (accountSubject: string | null, colorIndex: number) =>
      CalendarConnectionEntity.connect({
        organizationId: testId('0b3e2a1c-1111-4c5d-8e6f-70819203b4c5'),
        userId: testId('0b3e2a1c-2222-4c5d-8e6f-70819203b4c5'),
        accountEmail: 'ana@example.com',
        accountSubject,
        colorIndex,
        refreshTokenSealed: Buffer.from('sealed'),
        scopes: [],
      });
    const [unnamed, named, other] = [held(null, 0), held('sub-ana', 1), held('sub-ben', 2)];
    const grant = {
      accountEmail: 'ana@example.com',
      accountSubject: 'sub-ana',
      refreshTokenSealed: Buffer.from('new'),
      scopes: [],
    };

    expect(heldAccountOf([unnamed, other, named], grant)).toBe(named);
    expect(heldAccountOf([other, unnamed], grant)).toBe(unnamed);
    expect(heldAccountOf([other], grant)).toBeUndefined();
  });
});
