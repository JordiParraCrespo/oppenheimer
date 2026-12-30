import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { DeviceCookieJar } from '../../infrastructure/device-accounts.port';

export class SignOutAllDeviceAccountsCommand extends CommandBase {
  readonly jar: DeviceCookieJar;

  constructor(props: CommandProps<SignOutAllDeviceAccountsCommand>) {
    super(props);
    this.jar = props.jar;
  }
}
