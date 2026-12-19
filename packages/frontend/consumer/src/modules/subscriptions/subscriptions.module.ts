import { ContainerModule } from 'inversify';
import { TOKENS } from '../../di/tokens';
import { SubscriptionsRepository } from './subscriptions.repository';

export const SubscriptionsModule = new ContainerModule(({ bind }) => {
  bind(TOKENS.SubscriptionsRepository).to(SubscriptionsRepository).inSingletonScope();
});
