import { applyApiClientConfig } from '@oppenheimer/api-client';
import { ContainerModule } from 'inversify';
import { TOKENS } from '../../di/tokens';
import { AccountScopedStorageService } from '../active-account/account-storage';
import type { IAnalyticsClient } from '../analytics/analytics.client';
import { NoopAnalyticsClient } from '../analytics/noop-analytics.client';
import type { IAuthClient } from '../auth/auth.client';
import type { IErrorReportingClient } from '../error-reporting/error-reporting.client';
import { NoopErrorReportingClient } from '../error-reporting/noop-error-reporting.client';
import type { FeatureFlagsClientContext } from '../feature-flags/feature-flags.client';
import type { EventSourceFactory } from './server-event-stream';
import type { IStorageService } from './storage.service';

export interface CoreModuleConfig {
  apiBaseUrl: string;
  storage: IStorageService;
  authClient: IAuthClient;
  analytics?: IAnalyticsClient;
  errorReporting?: IErrorReportingClient;
  featureFlags?: FeatureFlagsClientContext;
  eventSource?: EventSourceFactory;
}

export function createCoreModule(config: CoreModuleConfig): ContainerModule {
  return new ContainerModule(({ bind }) => {
    applyApiClientConfig({
      baseUrl: config.apiBaseUrl,
      credentials: 'include',
      headers: () => config.authClient.getAuthHeaders(),
    });

    bind<string>(TOKENS.ApiBaseUrl).toConstantValue(config.apiBaseUrl);
    bind<IStorageService>(TOKENS.StorageService).toConstantValue(
      new AccountScopedStorageService(config.storage),
    );
    bind<IStorageService>(TOKENS.DeviceStorageService).toConstantValue(config.storage);
    bind<IAuthClient>(TOKENS.AuthClient).toConstantValue(config.authClient);
    bind<IAnalyticsClient>(TOKENS.AnalyticsClient).toConstantValue(
      config.analytics ?? new NoopAnalyticsClient(),
    );
    bind<IErrorReportingClient>(TOKENS.ErrorReportingClient).toConstantValue(
      config.errorReporting ?? new NoopErrorReportingClient(),
    );
    bind<FeatureFlagsClientContext>(TOKENS.FeatureFlagsClientContext).toConstantValue(
      config.featureFlags ?? {},
    );
    if (config.eventSource) {
      bind<EventSourceFactory>(TOKENS.EventSourceFactory).toConstantValue(config.eventSource);
    }
  });
}
