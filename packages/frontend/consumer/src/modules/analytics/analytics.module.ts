import { ContainerModule } from 'inversify';
import { TOKENS } from '../../di/tokens';
import { AnalyticsRepository } from './analytics.repository';

export const AnalyticsModule = new ContainerModule(({ bind }) => {
  bind(TOKENS.AnalyticsRepository).to(AnalyticsRepository).inSingletonScope();
});
