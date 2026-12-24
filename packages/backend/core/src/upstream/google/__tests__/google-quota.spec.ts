import { describe, expect, it } from 'vitest';
import { googleBucketsOf, readQuotaRefusal } from '../google-quota';

/**
 * What Google's refusal means for our buckets, read from its body alone. A
 * misread one either pauses every connected account for one person's limit, or
 * keeps calling a project Google already refused.
 */

const [ANA, PROJECT] = googleBucketsOf('ana');

const body = (reasons: unknown[], status?: string) =>
  JSON.stringify({ error: { code: 403, errors: reasons.map((reason) => ({ reason })), status } });

const NOT_LIMITED = { limited: false };
const PERSON = { limited: true, bucket: ANA };
const EVERYONE = { limited: true, bucket: PROJECT };

describe('googleBucketsOf', () => {
  it('counts a call against its connection first, then the project they share', () => {
    expect(googleBucketsOf('ana')).toEqual(['connection:ana', 'project']);
  });
});

describe('readQuotaRefusal', () => {
  it.each([
    ['the person’s rate', body(['userRateLimitExceeded']), PERSON, PERSON],
    ['the project’s rate', body(['rateLimitExceeded']), EVERYONE, PERSON],
    ['the project’s quota', body(['quotaExceeded']), EVERYONE, PERSON],
    ['the project’s day', body(['dailyLimitExceeded']), EVERYONE, PERSON],
    ['a status and no reason', body([], 'RESOURCE_EXHAUSTED'), EVERYONE, PERSON],
    [
      'the person’s rate under the same status',
      body(['userRateLimitExceeded'], 'RESOURCE_EXHAUSTED'),
      PERSON,
      PERSON,
    ],
    [
      'both, the project’s first',
      body(['rateLimitExceeded', 'userRateLimitExceeded']),
      PERSON,
      PERSON,
    ],
    ['a quota after an unrelated reason', body(['forbidden', 'quotaExceeded']), EVERYONE, PERSON],
    ['a permission', body(['forbidden'], 'PERMISSION_DENIED'), NOT_LIMITED, NOT_LIMITED],
    ['a reason in another case', body(['RateLimitExceeded']), NOT_LIMITED, NOT_LIMITED],
  ])(
    'reads %s, for either quota and for a call that is the person’s',
    (_name, text, either, person) => {
      expect(readQuotaRefusal(ANA, 'either')(text)).toEqual(either);
      expect(readQuotaRefusal(ANA, 'person')(text)).toEqual(person);
    },
  );

  // What breaks this: a proxy's page or a changed shape thrown out of the limiter as a TypeError.
  it.each([
    ['nothing', ''],
    ['HTML', '<html>rateLimitExceeded</html>'],
    ['null', 'null'],
    ['a list', '[{"error":{"status":"RESOURCE_EXHAUSTED"}}]'],
    ['an OAuth error, a word and not an object', '{"error":"rate_limit_exceeded"}'],
    ['errors that are no list', '{"error":{"errors":{"reason":"quotaExceeded"}}}'],
    [
      'entries that are no objects',
      '{"error":{"errors":[null,"quotaExceeded",["quotaExceeded"]]}}',
    ],
    ['entries with no reason', '{"error":{"errors":[{},{"reason":null}]}}'],
  ])('reads %s as naming no quota', (_name, text) => {
    expect(readQuotaRefusal(ANA, 'either')(text)).toEqual(NOT_LIMITED);
    expect(readQuotaRefusal(ANA, 'person')(text)).toEqual(NOT_LIMITED);
  });
});
