import { QueryBase } from '@oppenheimer/backend-ddd';
import type { DeviceCookieJar } from '../../infrastructure/device-accounts.port';

export class ListDeviceAccountsQuery extends QueryBase {
  readonly jar: DeviceCookieJar;

  constructor(jar: DeviceCookieJar) {
    super();
    this.jar = jar;
  }
}
