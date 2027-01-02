export { type AccountStorage, accountStorage } from './account-storage';
export { createActiveAccountModule } from './active-account.module';
export type { DeviceAccountsSource } from './active-account.repository';
export {
  ActiveAccountService,
  type BroadcastChannelFactory,
  type BroadcastChannelLike,
  type DeviceAccountsMessage,
} from './active-account.service';
export {
  type AccountNotice,
  type ActiveAccountState,
  type ActiveAccountStore,
  activeAccountStore,
  tabAccountId,
} from './active-account.state';
export { deviceStorage, type SyncStorage, tabStorage } from './browser-storage';
/** @public What a switch of account would lose, asked by the account menu before it switches. */
export { unsavedInput } from './unsaved-input';
