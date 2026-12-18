import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { DEVICE_ACCOUNTS } from '../../auth.di-tokens';
import type { DeviceAccountsPort } from '../../infrastructure/device-accounts.port';
import { SignOutAllDeviceAccountsCommand } from './sign-out-all-device-accounts.command';

/** Answers the cookies that clear the device, which no query could read back. */
@CommandHandler(SignOutAllDeviceAccountsCommand)
export class SignOutAllDeviceAccountsCommandHandler
  implements ICommandHandler<SignOutAllDeviceAccountsCommand, { setCookies: string[] }>
{
  constructor(
    @Inject(DEVICE_ACCOUNTS)
    private readonly devices: DeviceAccountsPort,
  ) {}

  execute(command: SignOutAllDeviceAccountsCommand): Promise<{ setCookies: string[] }> {
    return this.devices.signOutAll(command.jar);
  }
}
