import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { DEVICE_ACCOUNTS } from '../../auth.di-tokens';
import type {
  DeviceAccountsAnswer,
  DeviceAccountsPort,
} from '../../infrastructure/device-accounts.port';
import { SignOutDeviceAccountCommand } from './sign-out-device-account.command';

/**
 * Answers the accounts left and the cookies that leave them, not an id: both
 * are about this device's cookie jar, which no query could read back once the
 * response has changed it.
 */
@CommandHandler(SignOutDeviceAccountCommand)
export class SignOutDeviceAccountCommandHandler
  implements ICommandHandler<SignOutDeviceAccountCommand, DeviceAccountsAnswer>
{
  constructor(
    @Inject(DEVICE_ACCOUNTS)
    private readonly devices: DeviceAccountsPort,
  ) {}

  execute(command: SignOutDeviceAccountCommand): Promise<DeviceAccountsAnswer> {
    return this.devices.signOut(command.jar);
  }
}
