import { heyApiSdk } from '@oppenheimer/api-client';
import { ACCOUNT_HEADER, type DeviceAccount } from '@oppenheimer/shared';
import { injectable } from 'inversify';
import { callApi } from '../core/errors';
import { ActiveAccountErrors } from './active-account.errors';

/**
 * The device's accounts, through the API's façade (Better Auth's own
 * multi-session routes are closed: they hand tokens to the page).
 */
@injectable()
export class ActiveAccountRepository {
  /**
   * Asked without the tab's account (`null` drops the header the client
   * config adds): the list is the device's, and a tab whose account has just
   * left the device must still be able to read it.
   */
  list(): Promise<DeviceAccount[]> {
    return callApi(ActiveAccountErrors.LIST_FAILED, async (api) => {
      const body = await api.body(
        heyApiSdk.listDeviceAccounts({ headers: { [ACCOUNT_HEADER]: null } }),
      );
      return body.accounts;
    });
  }

  /** Signs `accountId` out of this device; answers the accounts left. */
  signOut(accountId: string): Promise<DeviceAccount[]> {
    return callApi(ActiveAccountErrors.SIGN_OUT_FAILED, async (api) => {
      const body = await api.body(
        heyApiSdk.signOutDeviceAccount({ headers: { [ACCOUNT_HEADER]: accountId } }),
      );
      return body.accounts;
    });
  }

  signOutAll(): Promise<void> {
    return callApi(ActiveAccountErrors.SIGN_OUT_ALL_FAILED, async (api) => {
      await api.result(heyApiSdk.signOutAllDeviceAccounts({ headers: { [ACCOUNT_HEADER]: null } }));
    });
  }
}
