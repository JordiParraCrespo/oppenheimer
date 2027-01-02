import { Logger } from '@nestjs/common';
import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { commandBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import { adminAuthFake } from '../../../__tests__/admin-ports.spec-support';
import { SetUserPasswordCommand } from '../set-user-password.command';
import { SetUserPasswordCommandHandler } from '../set-user-password.command-handler';

/**
 * What an administrator's new password takes back, and from when. That the
 * credentials really stop working is `admin-set-password.integration.spec.ts`.
 */
describe('SetUserPasswordCommandHandler', () => {
  const START = Time.fromDate(new Date('2027-01-01T12:00:00.000Z'));
  const command = new SetUserPasswordCommand({
    headers: {},
    userId: testId('user-1'),
    newPassword: 'a new password',
  });
  let clock: FakeClock;

  beforeEach(() => {
    clock = new FakeClock(START);
  });

  /** An admin plugin that takes a second to store the password. */
  const slowAdmin = () =>
    adminAuthFake({
      setPassword: async () => {
        clock.advance(Duration.seconds(1));
        return { success: true };
      },
      endSessions: async () => undefined,
    });

  // A cutoff read before the password is stored would spare a credential
  // issued with the old password in between.
  it('takes back what was issued up to the moment the password was set', async () => {
    const admin = slowAdmin();
    const bus = commandBusFake(async () => undefined);

    await expect(
      new SetUserPasswordCommandHandler(admin, bus, clock).execute(command),
    ).resolves.toEqual({ success: true });

    expect(bus.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        resetAt: START.add(Duration.seconds(1)).toDate(),
      }),
    );
    expect(admin.endSessions).toHaveBeenCalledWith('user-1');
  });

  it('leaves the sessions alive and says so when the credentials could not be taken back', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const admin = slowAdmin();
    const bus = commandBusFake(async () => {
      throw new Error('database down');
    });

    await expect(
      new SetUserPasswordCommandHandler(admin, bus, clock).execute(command),
    ).rejects.toMatchObject({ code: 'ADMIN_008' });

    expect(admin.endSessions).not.toHaveBeenCalled();
    error.mockRestore();
  });
});
