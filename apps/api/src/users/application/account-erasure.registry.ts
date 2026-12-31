import { Injectable } from '@nestjs/common';
import type { UserId } from '@oppenheimer/shared';
import {
  ACCOUNT_ERASURE_STEPS,
  type AccountErasurePort,
  type AccountHoldPort,
} from './account-erasure.port';
import { UserHeldElsewhereError } from './user-errors.factory';

/**
 * What goes with an account, collected at boot through
 * {@link UsersModule.contributeAccountErasure} and run in
 * {@link ACCOUNT_ERASURE_STEPS} order.
 */
@Injectable()
export class AccountErasureRegistry {
  private readonly contributions: AccountErasurePort[] = [];
  private readonly holds: AccountHoldPort[] = [];

  registerAll(contributions: readonly AccountErasurePort[]): void {
    for (const contribution of contributions) {
      if (!this.contributions.includes(contribution)) this.contributions.push(contribution);
    }
  }

  registerHolds(holds: readonly AccountHoldPort[]): void {
    for (const hold of holds) {
      if (!this.holds.includes(hold)) this.holds.push(hold);
    }
  }

  /** Throws `USER_004` when a row in a workspace that stays names the account. */
  async assertErasable(userId: UserId): Promise<void> {
    for (const hold of this.holds) {
      if (await hold.holdsAccount(userId)) throw new UserHeldElsewhereError();
    }
  }

  async eraseFor(userId: UserId): Promise<void> {
    for (const step of ACCOUNT_ERASURE_STEPS) {
      for (const contribution of this.contributions) {
        if (contribution.step === step) await contribution.eraseFor(userId);
      }
    }
  }
}
