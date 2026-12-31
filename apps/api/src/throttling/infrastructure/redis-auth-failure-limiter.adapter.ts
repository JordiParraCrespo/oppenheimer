import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Clock, Duration, loggedError } from '@oppenheimer/backend-core';
import type Redis from 'ioredis';
import type { AuthFailureLimiterPort } from '../../auth/application/auth-failure-limiter.port';
import { REDIS_CLIENT } from '../../redis/redis.di-tokens';
import { authFailureLimiterLog } from './auth-failure-log.util';
import { RedisThrottlerStorage, throttleKeys } from './redis-throttler.adapter';

/** The counter's name in `RedisThrottlerStorage` — its keys are `throttle:auth-failures:ip:<ip>`. */
const THROTTLER_NAME = 'auth-failures';

/**
 * How long a success vouches for its credential while its address is blocked,
 * and how often one replica refreshes that voucher. The refresh interval keeps
 * a busy credential to one write every few minutes instead of one per request.
 */
const VOUCHER_TTL_SECONDS = Duration.minutes(10).toSeconds();
const VOUCHER_REFRESH_MS = Duration.minutes(5).toMilliseconds();
const VOUCHER_MEMORY = 10_000;

/**
 * {@link AuthFailureLimiterPort} on the rate limiter's own Redis counters: a refusal
 * goes through the same atomic script every rate limit uses, whose `:blocked` key is
 * the block. Fails open throughout, like the limiter itself.
 */
@Injectable()
export class RedisAuthFailureLimiter implements AuthFailureLimiterPort {
  private readonly logger = new Logger(RedisAuthFailureLimiter.name);

  /** When this replica last wrote each credential's voucher. */
  private readonly vouched = new Map<string, number>();

  constructor(
    private readonly storage: RedisThrottlerStorage,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly configService: ConfigService,
    private readonly clock: Clock,
  ) {}

  recordFailure(ip: string): void {
    void this.storage
      .increment(
        failureKey(ip),
        this.failureWindowMs,
        this.failureLimit,
        this.blockMs,
        THROTTLER_NAME,
      )
      .catch((error: unknown) =>
        this.logger.warn(authFailureLimiterLog('Auth failure not counted', loggedError(error))),
      );
  }

  recordSuccess(credentialKey: string): void {
    const now = this.clock.now().toEpochMilliseconds();
    const last = this.vouched.get(credentialKey);
    if (last !== undefined && now - last < VOUCHER_REFRESH_MS) return;

    if (this.vouched.size >= VOUCHER_MEMORY) this.vouched.clear();
    this.vouched.set(credentialKey, now);
    void this.redis
      .set(voucherKey(credentialKey), '1', 'EX', VOUCHER_TTL_SECONDS)
      .catch((error: unknown) => {
        this.vouched.delete(credentialKey);
        this.logger.warn(
          authFailureLimiterLog('Credential voucher not written', loggedError(error)),
        );
      });
  }

  async retryAfter(ip: string, credentialKey: string): Promise<number> {
    try {
      const replies = await this.redis
        .multi()
        .pttl(throttleKeys(THROTTLER_NAME, failureKey(ip)).blocked)
        .exists(voucherKey(credentialKey))
        .exec();
      const blockMs = Number(replies?.[0]?.[1] ?? -2);
      const vouched = Number(replies?.[1]?.[1] ?? 0) === 1;
      return blockMs > 0 && !vouched ? Math.ceil(Duration.milliseconds(blockMs).toSeconds()) : 0;
    } catch (error) {
      this.logger.warn(
        authFailureLimiterLog('Auth failure budget unavailable; allowing', loggedError(error)),
      );
      return 0;
    }
  }

  /** Refused credentials an address may present per window before it is refused outright. */
  private get failureLimit(): number {
    return this.configService.getOrThrow<number>('throttling.authFailureLimit');
  }

  private get failureWindowMs(): number {
    return Duration.seconds(
      this.configService.getOrThrow<number>('throttling.authFailureWindowSeconds'),
    ).toMilliseconds();
  }

  private get blockMs(): number {
    return Duration.seconds(
      this.configService.getOrThrow<number>('throttling.authFailureBlockSeconds'),
    ).toMilliseconds();
  }
}

function failureKey(ip: string): string {
  return `ip:${ip}`;
}

function voucherKey(credentialKey: string): string {
  return `throttle:auth-ok:${credentialKey}`;
}
