import type { NestExpressApplication } from '@nestjs/platform-express';

/**
 * Trusts the configured number of reverse-proxy hops, so `req.ip` is the real
 * client: the throttler keys on it, and API-token IP allowlists and audit logs
 * record it. 0 means no proxy, and leaves `trust proxy` off, so a client that
 * connects directly cannot spoof `X-Forwarded-For`.
 */
export function trustProxyHops(app: Pick<NestExpressApplication, 'set'>, hops: number): void {
  if (hops > 0) app.set('trust proxy', hops);
}
