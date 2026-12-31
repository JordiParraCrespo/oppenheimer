/**
 * Proves adding the time primitives changed no earlier runtime export of the
 * package; the type-only exports are held by the consumers' own builds.
 */
import { describe, expect, it } from 'vitest';
import * as core from '../../index';

/** The runtime exports the package had before the time primitives were added. */
const BEFORE_TIME = [
  'AllExceptionsFilter',
  'ApiAuthProblemResponses',
  'ApiProblemResponse',
  'AppError',
  'CapabilitiesService',
  'GoogleOAuthClient',
  'HttpMetricsModule',
  'InjectMetric',
  'LoggingModule',
  'METRICS_REGISTRY',
  'MetricsModule',
  'NDJSON_CONTENT_TYPE',
  'ProblemDetailsDto',
  'QuietBootLogger',
  'RequestContextMiddleware',
  'SanitizePipe',
  'UpstreamLimiter',
  'configKeySealer',
  'createAuthRouteLoggingMiddleware',
  'createMetricsProvider',
  'describeError',
  'googleBucketsOf',
  'httpMetricRoute',
  'likeContains',
  'ndjsonLines',
  'requestMemo',
  'requireFound',
  'storableJson',
  'storableText',
  'toPageMeta',
  'upstreamRateLimitOf',
];

/** Runtime exports added after the time primitives, each named here when it lands. */
const AFTER_TIME = [
  'ClockModule',
  'GUARD_FORBIDDEN',
  'accountOfIdToken',
  'appErrorOf',
  'escapeLike',
  'fetchUpstream',
  'ifMatchVersion',
  'isUploadTooLarge',
  'loggedError',
  'loggedStack',
  'namedCatalogErrors',
  'namedErrorClass',
  'rootCauseOf',
  'secretBucket',
  'untilAborted',
  'unmappedIpAddress',
];

describe('the package surface', () => {
  it('keeps every earlier export and adds only the time primitives and those after them', () => {
    expect(Object.keys(core).sort()).toEqual(
      [
        ...BEFORE_TIME,
        'Clock',
        'Duration',
        'FakeClock',
        'Time',
        'systemClock',
        ...AFTER_TIME,
      ].sort(),
    );
  });
});
