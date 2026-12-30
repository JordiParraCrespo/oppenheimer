import { ContainerModule } from 'inversify';
import { TOKENS } from '../../di/tokens';
import { ActiveAccountRepository, type DeviceAccountsSource } from './active-account.repository';
import { ActiveAccountService, browserChannel } from './active-account.service';
import { activeAccountStore } from './active-account.state';

/** The browser's accounts unless the platform hands in its own `source`. */
export const createActiveAccountModule = (source?: DeviceAccountsSource) =>
  new ContainerModule(({ bind }) => {
    bind(TOKENS.ActiveAccountStore).toConstantValue(activeAccountStore);
    if (source) bind(TOKENS.ActiveAccountRepository).toConstantValue(source);
    else bind(TOKENS.ActiveAccountRepository).to(ActiveAccountRepository).inSingletonScope();
    bind(TOKENS.ActiveAccountService).to(ActiveAccountService).inSingletonScope();
    bind(TOKENS.BroadcastChannelFactory).toConstantValue(browserChannel);
  });
