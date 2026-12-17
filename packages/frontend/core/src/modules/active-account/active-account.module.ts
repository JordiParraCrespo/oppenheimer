import { ContainerModule } from 'inversify';
import { TOKENS } from '../../di/tokens';
import { ActiveAccountRepository } from './active-account.repository';
import { ActiveAccountService, browserChannel } from './active-account.service';
import { activeAccountStore } from './active-account.state';

export const ActiveAccountModule = new ContainerModule(({ bind }) => {
  bind(TOKENS.ActiveAccountStore).toConstantValue(activeAccountStore);
  bind(TOKENS.ActiveAccountRepository).to(ActiveAccountRepository).inSingletonScope();
  bind(TOKENS.ActiveAccountService).to(ActiveAccountService).inSingletonScope();
  bind(TOKENS.BroadcastChannelFactory).toConstantValue(browserChannel);
});
