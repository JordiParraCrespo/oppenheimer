/**
 * DI tokens of the kernel: what every product package and every app can rely
 * on being bound. A product package declares its own tokens next to its
 * modules (`@oppenheimer/frontend-consumer`) and spreads
 * these in, so a product service injects `TOKENS.AnalyticsService` the same
 * way a kernel one does.
 */
export const TOKENS = {
  /** The API's origin, or empty for same-origin: what a socket URL is built on. */
  ApiBaseUrl: Symbol.for('ApiBaseUrl'),
  /** How this platform dials a Server-Sent Events stream; unbound, the browser's `EventSource`. */
  EventSourceFactory: Symbol.for('EventSourceFactory'),
  /** The account-scoped store: every key under the tab's account. */
  StorageService: Symbol.for('StorageService'),
  /** The platform's store as it is, for what is the device's rather than an account's. */
  DeviceStorageService: Symbol.for('DeviceStorageService'),
  ActiveAccountStore: Symbol.for('ActiveAccountStore'),
  ActiveAccountRepository: Symbol.for('ActiveAccountRepository'),
  ActiveAccountService: Symbol.for('ActiveAccountService'),
  /** How the tabs of a device reach each other; unbound, the browser's `BroadcastChannel`. */
  BroadcastChannelFactory: Symbol.for('BroadcastChannelFactory'),
  AnalyticsClient: Symbol.for('AnalyticsClient'),
  AnalyticsService: Symbol.for('AnalyticsService'),
  AuthClient: Symbol.for('AuthClient'),
  ErrorReportingClient: Symbol.for('ErrorReportingClient'),
  ErrorReportingService: Symbol.for('ErrorReportingService'),
  AuthRepository: Symbol.for('AuthRepository'),
  AuthStore: Symbol.for('AuthStore'),
  AuthService: Symbol.for('AuthService'),
  CapabilitiesRepository: Symbol.for('CapabilitiesRepository'),
  CapabilitiesService: Symbol.for('CapabilitiesService'),
  FeatureFlagsClientContext: Symbol.for('FeatureFlagsClientContext'),
  FeatureFlagsRepository: Symbol.for('FeatureFlagsRepository'),
  FeatureFlagsService: Symbol.for('FeatureFlagsService'),
  ReleaseRepository: Symbol.for('ReleaseRepository'),
  ReleaseService: Symbol.for('ReleaseService'),
  UserRepository: Symbol.for('UserRepository'),
  UsersService: Symbol.for('UsersService'),
  UserSettingsRepository: Symbol.for('UserSettingsRepository'),
  UserSettingsService: Symbol.for('UserSettingsService'),
} as const;
