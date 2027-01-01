import { BullModule } from '@nestjs/bullmq';
import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthzModule as AuthzKernelModule } from '@oppenheimer/backend-authz';
import { CacheModule } from '@oppenheimer/backend-cache';
import {
  AllExceptionsFilter,
  ClockModule,
  createAuthRouteLoggingMiddleware,
  Duration,
  LoggingModule,
  MetricsModule,
  RequestContextMiddleware,
} from '@oppenheimer/backend-core';
import { EmailModule } from '@oppenheimer/backend-email';
import { ErrorReportingModule } from '@oppenheimer/backend-error-reporting';
import { I18nModule } from '@oppenheimer/backend-i18n';
import { LlmModule } from '@oppenheimer/backend-llm';
import { StorageModule } from '@oppenheimer/backend-storage';
// The JSON files directly, not the package root: that entry is a TypeScript
// source the API's CommonJS build cannot require at runtime.
import en from '@oppenheimer/translations/en/index.json';
import es from '@oppenheimer/translations/es/index.json';
import { AuthModule as BetterAuthModule } from '@thallesp/nestjs-better-auth';
import type Redis from 'ioredis';
import { AdminModule } from './admin/admin.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { ApiTokensModule } from './api-tokens/api-tokens.module';
import { ArtifactsModule } from './artifacts/artifacts.module';
import { AuthModule } from './auth/auth.module';
import { ScopesGuard } from './auth/guards/scopes.guard';
import { withAuthClientIp } from './auth/infrastructure/auth-client-ip.util';
import { auth } from './auth/infrastructure/better-auth.config';
import { bindSessionStore } from './auth/infrastructure/better-auth-secondary-storage.adapter';
import { AuthzModule } from './authz/authz.module';
import { AutomationsModule } from './automations/automations.module';
import { BotsModule } from './bots/bots.module';
import { BotsChatModule } from './bots-chat/bots-chat.module';
import { BotMailModule } from './bots-chat/modules/mail/mail.module';
import { PlacesModule } from './bots-chat/modules/places/places.module';
import { WebModule } from './bots-chat/modules/web/web.module';
import { BotWorkModule } from './bots-chat/modules/work/work.module';
import { CalendarModule } from './calendar/calendar.module';
import { CapabilitiesModule } from './capabilities/capabilities.module';
import { CloudAgentsModule } from './cloud-agents/cloud-agents.module';
import {
  adminConfig,
  appConfig,
  automationsConfig,
  botsConfig,
  calendarConfig,
  cloudAgentsConfig,
  databaseConfig,
  emailConfig,
  githubAppConfig,
  healthConfig,
  hostsConfig,
  llmConfig,
  llmConfigFrom,
  mailConfig,
  oauthConfig,
  redisConfig,
  relayConfig,
  retentionConfig,
  sessionsConfig,
  slackConfig,
  storageConfig,
  throttlingConfig,
  voiceConfig,
} from './config';
import { resolveLogFile } from './config/app.config';
import { bootDataSourceFactory } from './config/boot-migrations';
import { type DatabaseConfig, poolOptions } from './config/database.config';
import { migrationGlobs } from './config/migration-paths';
import { DEFAULT_JOB_OPTIONS } from './config/queue-options.config';
import { type RedisConfig, redisConnectionOptions } from './config/redis.config';
import type { ThrottlingConfig } from './config/throttling.config';
import { TypeOrmQueryLogger } from './config/typeorm-query.logger';
import { FeatureFlagsModule } from './feature-flags/feature-flags.module';
import { GithubModule } from './github/github.module';
import { HealthModule } from './health/health.module';
import { HostsModule } from './hosts/hosts.module';
import { InboundEventsModule } from './inbound-events/inbound-events.module';
import { InboxModule } from './inbox/inbox.module';
import { MailModule } from './mail/mail.module';
import { OrganizationsModule } from './organizations/organizations.module';
import { OutboxModule } from './outbox/outbox.module';
import { ProfileModule } from './profile/profile.module';
import { ProjectsModule } from './projects/projects.module';
import { PullRequestsModule } from './pull-requests/pull-requests.module';
import { QueueModule } from './queue/queue.module';
import { CacheReadMetricsAdapter } from './redis/infrastructure/cache-metrics.adapter';
import { REDIS_CLIENT } from './redis/redis.di-tokens';
import { RedisModule } from './redis/redis.module';
import { RelayModule } from './relay/relay.module';
import { RolesModule } from './roles/roles.module';
import { HostAccessModule } from './sessions/modules/host-access/host-access.module';
import { PreviewsModule } from './sessions/modules/previews/previews.module';
import { SharingModule } from './sessions/modules/sharing/sharing.module';
import { SessionsModule } from './sessions/sessions.module';
import { SlackModule } from './slack/slack.module';
import { TasksModule } from './tasks/tasks.module';
import { TelegramModule } from './telegram/telegram.module';
import { CredentialThrottlerGuard } from './throttling/guards/credential-throttler.guard';
import { RedisThrottlerStorage } from './throttling/infrastructure/redis-throttler.adapter';
import { ThrottlingModule } from './throttling/throttling.module';
import { UsersModule } from './users/user.module';
import { VoiceModule } from './voice/voice.module';
import { WhatsappModule } from './whatsapp/whatsapp.module';
import { WorkspaceEventsModule } from './workspace-events/workspace-events.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [
        adminConfig,
        appConfig,
        databaseConfig,
        redisConfig,
        relayConfig,
        emailConfig,
        storageConfig,
        oauthConfig,
        githubAppConfig,
        healthConfig,
        hostsConfig,
        llmConfig,
        sessionsConfig,
        automationsConfig,
        botsConfig,
        calendarConfig,
        mailConfig,
        cloudAgentsConfig,
        slackConfig,
        retentionConfig,
        throttlingConfig,
        voiceConfig,
      ],
    }),
    // Sentry when `config/instrument.ts` started it, a no-op otherwise.
    ErrorReportingModule.forRoot(),
    LoggingModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        pretty: configService.get('app.nodeEnv') !== 'production',
        // SQL query lines are emitted at debug; the opt-in is pointless if
        // the logger's threshold (info by default) swallows them.
        level: configService.get('database.logQueries') ? 'debug' : undefined,
        file: configService.get('app.logFile'),
        // The container's healthcheck and the deploy gate call these every
        // few seconds; a failing one is still logged.
        quietPaths: ['/api/v1/health', '/api/v1/ready'],
      }),
    }),
    // What time it is, for every handler: `Clock`, a `FakeClock` in its spec.
    ClockModule,
    // The registry `/api/v1/metrics` renders; every module's metrics register
    // on it. Process metrics (heap, event loop lag, GC) come with it.
    MetricsModule.forRoot({ defaultLabels: { app: 'api' } }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        // Under the test runner, skip migrations entirely: TypeORM would load
        // the .ts migration files through vitest's module system and crash.
        // Migrations are exercised separately against a real database.
        const isTest = configService.get('app.nodeEnv') === 'test';
        // Building the OpenAPI document only needs the module graph, not a
        // live database, so `pnpm generate:openapi` runs anywhere.
        const isSchemaOnly = process.env.OPENAPI_GENERATION === 'true';
        return {
          type: 'postgres',
          manualInitialization: isSchemaOnly,
          host: configService.get('database.host'),
          port: configService.get('database.port'),
          username: configService.get('database.username'),
          password: configService.get('database.password'),
          database: configService.get('database.database'),
          // Pool size, connection wait and the statement, lock and
          // idle-in-transaction timeouts, tagged `api` in `pg_stat_activity`.
          extra: poolOptions(configService.getOrThrow<DatabaseConfig>('database'), 'api'),
          autoLoadEntities: true,
          synchronize: false,
          migrations: isTest ? [] : migrationGlobs(__dirname),
          // Never on this DataSource: its pool carries the request timeouts.
          // `bootDataSourceFactory` runs them on a connection of their own.
          migrationsRun: false,
          // Opt-in query logging (`DB_LOG_QUERIES=true`), off by default. The
          // custom logger drops bound parameters — they carry user data.
          ...(configService.get('database.logQueries')
            ? {
                logging: ['query', 'warn', 'error'] as const,
                logger: new TypeOrmQueryLogger(),
              }
            : {}),
        };
      },
      // Runs pending migrations first, on a single connection without the
      // timeouts above; skipped under test (no migrations) and for the OpenAPI
      // build (`manualInitialization`).
      dataSourceFactory: bootDataSourceFactory(),
    }),
    // The one Redis command connection (`REDIS_CLIENT`) everything but BullMQ
    // shares, closed on shutdown. BullMQ opens its own from the same
    // `redisConnectionOptions` below.
    RedisModule,
    ThrottlerModule.forRootAsync({
      imports: [ThrottlingModule],
      inject: [RedisThrottlerStorage, ConfigService],
      useFactory: (storage: RedisThrottlerStorage, configService: ConfigService) => {
        const throttling = configService.getOrThrow<ThrottlingConfig>('throttling');
        return {
          throttlers: [
            {
              ttl: Duration.seconds(throttling.defaultWindowSeconds).toMilliseconds(),
              limit: throttling.defaultLimit,
            },
          ],
          // Integration tests drive many requests through the same pipeline in
          // seconds; rate limiting there measures nothing but the limit itself.
          skipIf: () => process.env.NODE_ENV === 'test',
          // Counters live in Redis so the limit is the limit, not the limit times
          // the replica count. See `RedisThrottlerStorage`.
          storage,
        };
      },
    }),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        connection: redisConnectionOptions(configService.getOrThrow<RedisConfig>('redis')),
        // Every queue removes its finished jobs; a queue that needs retries
        // or a longer window sets its own in `QueueModule`.
        defaultJobOptions: DEFAULT_JOB_OPTIONS,
      }),
    }),
    EventEmitterModule.forRoot(),
    CapabilitiesModule,
    EmailModule.register(),
    StorageModule.register(),
    // Over the shared client, every key under `cache:`, so the cache never
    // mixes with BullMQ's `bull:*` or the throttler's `throttle:*`. Every
    // read is counted (`cache_reads_total`), for the hit rate.
    CacheModule.registerAsync({
      inject: [REDIS_CLIENT, CacheReadMetricsAdapter],
      useFactory: (client: Redis, metrics: CacheReadMetricsAdapter) => ({
        client,
        keyPrefix: 'cache:',
        onRead: metrics.observe,
      }),
    }),
    // The deployment's LLM provider, for short best-effort calls (a session's
    // title). `none` by default; see `config/llm.config.ts`.
    LlmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => llmConfigFrom(configService),
    }),
    // `middleware` is what gets `/api/auth/*` into the request log: Better
    // Auth mounts its handler straight onto the HTTP adapter before Nest
    // binds consumer middleware, so the `nestjs-pino` logger never sees those
    // routes. The wrapper logs them with the same hardened defaults.
    BetterAuthModule.forRoot({
      auth,
      disableGlobalAuthGuard: true,
      // A bot message (`BOT_MESSAGE_MAX`, 80,000 characters) is up to about
      // 480 KB as JSON (a `\uXXXX` escape is 6 bytes); Express's 100 KB
      // default refused a pasted log.
      bodyParser: { json: { limit: '512kb' } },
      // Its lines go to LOG_FILE too, so sign-ins reach Loki with the rest.
      // Wrapped so Better Auth's rate limit keys on the address `TRUST_PROXY`
      // trusts, never on a forwarded header as sent (`auth-client-ip.util.ts`).
      middleware: withAuthClientIp(
        createAuthRouteLoggingMiddleware({
          pretty: process.env.NODE_ENV !== 'production',
          file: resolveLogFile(process.env.LOG_FILE),
        }),
      ),
    }),
    OutboxModule,
    // The bundles are the same JSON the web app loads, so a string
    // is written once and a translator edits one file — and an email, which
    // has no request to negotiate a language from, renders from the
    // recipient's stored preference instead.
    I18nModule.forRoot({
      bundles: { en, es },
      defaultLocale: 'en',
      defaultTimeZone: 'UTC',
    }),
    AuthzKernelModule.forRoot(),
    AuthModule,
    AuthzModule,
    ApiTokensModule,
    UsersModule,
    ProfileModule,
    RolesModule,
    // The Better Auth organization row is the personal workspace; the roster
    // and invitation routes
    // it ships stay until the teams slice needs them.
    OrganizationsModule,
    InboundEventsModule,
    GithubModule,
    HostsModule,
    AdminModule,
    FeatureFlagsModule,
    ProjectsModule,
    SessionsModule,
    HostAccessModule,
    PreviewsModule,
    SharingModule,
    AutomationsModule,
    // The console's change feed, published from the outbox after each commit.
    WorkspaceEventsModule,
    TasksModule,
    AnalyticsModule,
    CalendarModule,
    MailModule,
    WhatsappModule,
    TelegramModule,
    SlackModule,
    CloudAgentsModule,
    PullRequestsModule,
    BotsModule,
    BotsChatModule,
    BotMailModule,
    PlacesModule,
    WebModule,
    BotWorkModule,
    VoiceModule,
    InboxModule,
    ArtifactsModule,
    RelayModule,
    HealthModule,
    QueueModule,
  ],
  providers: [
    // Keyed on the calling credential, not the source IP — see the guard.
    { provide: APP_GUARD, useClass: CredentialThrottlerGuard },
    // Registered globally so a route that forgets to declare its scope
    // requirements is closed to scoped credentials rather than open by
    // omission. Browser sessions pass straight through.
    { provide: APP_GUARD, useClass: ScopesGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    // Better Auth's session cache runs on the shared Redis connection. `auth`
    // is configured at module scope, so the connection is handed to it here,
    // once the injector has one, and taken back before `RedisModule` closes it.
    {
      provide: 'BETTER_AUTH_SESSION_STORE',
      inject: [REDIS_CLIENT],
      useFactory: (client: Redis) => bindSessionStore(client),
    },
  ],
})
export class AppModule implements NestModule {
  // The correlation id is opened in middleware, ahead of the guards above: a
  // 401, 403 or 429 a guard throws carries the same id as the log line and
  // the `x-correlation-id` response header. See `RequestContextMiddleware`.
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestContextMiddleware).forRoutes('{*splat}');
  }
}
