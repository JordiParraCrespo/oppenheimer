import 'reflect-metadata';
import { Container, type ContainerModule } from 'inversify';
import type { ActiveAccountService, DeviceAccountsSource } from '../modules/active-account';
import { createActiveAccountModule } from '../modules/active-account';
import type { AnalyticsService } from '../modules/analytics';
import { AnalyticsModule } from '../modules/analytics';
import type { IAnalyticsClient } from '../modules/analytics/analytics.client';
import type { AuthService } from '../modules/auth';
import { AuthModule } from '../modules/auth';
import type { IAuthClient } from '../modules/auth/auth.client';
import type { CapabilitiesService } from '../modules/capabilities';
import { CapabilitiesModule } from '../modules/capabilities';
import { createCoreModule } from '../modules/core/core.module';
import type { EventSourceFactory } from '../modules/core/server-event-stream';
import type { IStorageService } from '../modules/core/storage.service';
import type { ErrorReportingService } from '../modules/error-reporting';
import { ErrorReportingModule } from '../modules/error-reporting';
import type { IErrorReportingClient } from '../modules/error-reporting/error-reporting.client';
import type { FeatureFlagsClientContext, FeatureFlagsService } from '../modules/feature-flags';
import { FeatureFlagsModule } from '../modules/feature-flags';
import type { ReleaseService } from '../modules/release';
import { ReleaseModule } from '../modules/release';
import type { UserSettingsService } from '../modules/user-settings';
import { UserSettingsModule } from '../modules/user-settings';
import type { UsersService } from '../modules/users';
import { UsersModule } from '../modules/users';
import { TOKENS } from './tokens';

export interface OppenheimerAppConfig {
  apiBaseUrl: string;
  storage: IStorageService;
  /** Platform-specific Better Auth client adapter. */
  authClient: IAuthClient;
  /**
   * Platform-specific analytics adapter. Omit it and the app runs against a
   * no-op client — events are dropped.
   */
  analytics?: IAnalyticsClient;
  /**
   * Platform-specific error reporting adapter. Omit it and errors are only
   * shown, never sent.
   */
  errorReporting?: IErrorReportingClient;
  /**
   * What this app reports about itself when it asks for its feature flags —
   * `{ platform: 'web', appVersion: '2.1.0' }`.
   */
  featureFlags?: FeatureFlagsClientContext;
  /**
   * How this platform dials a Server-Sent Events stream, for one without the
   * browser's `EventSource` (React Native). Omit it on the web.
   */
  eventSource?: EventSourceFactory;
  /**
   * The product's modules, such as `consumerModules` from
   * `@oppenheimer/frontend-consumer`. The kernel binds what every product
   * shares (session, users, user settings, capabilities, analytics, feature
   * flags); the app decides which product it is by what it loads here.
   */
  modules?: ContainerModule[];
  /**
   * Where the device's accounts are listed and signed out, for a platform that
   * keeps each account's session cookie itself (the phone app). Omit it on the
   * web: a browser's accounts are its cookie jar, read through the API.
   */
  deviceAccounts?: DeviceAccountsSource;
}

export class OppenheimerApp {
  private constructor(public readonly container: Container) {}

  static create(config: OppenheimerAppConfig): OppenheimerApp {
    const container = new Container();

    container.load(createCoreModule(config));

    container.load(AnalyticsModule);
    container.load(ErrorReportingModule);
    container.load(createActiveAccountModule(config.deviceAccounts));
    container.load(AuthModule);
    container.load(CapabilitiesModule);
    container.load(FeatureFlagsModule);
    container.load(ReleaseModule);
    container.load(UsersModule);
    container.load(UserSettingsModule);

    if (config.modules) {
      for (const mod of config.modules) {
        container.load(mod);
      }
    }

    return new OppenheimerApp(container);
  }

  get auth(): AuthService {
    return this.container.get(TOKENS.AuthService);
  }

  get activeAccount(): ActiveAccountService {
    return this.container.get(TOKENS.ActiveAccountService);
  }

  get users(): UsersService {
    return this.container.get(TOKENS.UsersService);
  }

  get userSettings(): UserSettingsService {
    return this.container.get(TOKENS.UserSettingsService);
  }

  get analytics(): AnalyticsService {
    return this.container.get(TOKENS.AnalyticsService);
  }

  get errors(): ErrorReportingService {
    return this.container.get(TOKENS.ErrorReportingService);
  }

  get capabilities(): CapabilitiesService {
    return this.container.get(TOKENS.CapabilitiesService);
  }

  get release(): ReleaseService {
    return this.container.get(TOKENS.ReleaseService);
  }

  get featureFlags(): FeatureFlagsService {
    return this.container.get(TOKENS.FeatureFlagsService);
  }
}
