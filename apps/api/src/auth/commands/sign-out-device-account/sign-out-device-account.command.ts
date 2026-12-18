import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { DeviceCookieJar } from '../../infrastructure/device-accounts.port';

export class SignOutDeviceAccountCommand extends CommandBase {
  readonly jar: DeviceCookieJar;

  constructor(props: CommandProps<SignOutDeviceAccountCommand>) {
    super(props);
    this.jar = props.jar;
  }
}
