export { type AccountStorage, accountStorage } from './account-storage';
export { ActiveAccountModule } from './active-account.module';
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
export { deviceStorage, type SyncStorage } from './browser-storage';
/** @public What a switch of account would lose, asked by the account menu before it switches. */
export { unsavedInput } from './unsaved-input';
