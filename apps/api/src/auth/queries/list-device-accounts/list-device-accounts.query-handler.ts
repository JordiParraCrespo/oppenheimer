import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { DEVICE_ACCOUNTS } from '../../auth.di-tokens';
import type {
  DeviceAccountsAnswer,
  DeviceAccountsPort,
} from '../../infrastructure/device-accounts.port';
import { ListDeviceAccountsQuery } from './list-device-accounts.query';

/**
 * A read that may repair the device: it adopts the default session when it
 * has no cookie of its own, so a second sign-in keeps the first account.
 */
@QueryHandler(ListDeviceAccountsQuery)
export class ListDeviceAccountsQueryHandler
  implements IQueryHandler<ListDeviceAccountsQuery, DeviceAccountsAnswer>
{
  constructor(
    @Inject(DEVICE_ACCOUNTS)
    private readonly devices: DeviceAccountsPort,
  ) {}

  execute(query: ListDeviceAccountsQuery): Promise<DeviceAccountsAnswer> {
    return this.devices.list(query.jar);
  }
}
