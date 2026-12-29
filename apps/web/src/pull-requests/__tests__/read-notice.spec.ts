// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readNoticeOf } from '../screens/pull-request-analytics/lib/read-notice';

describe('the notice for what a read could not show', () => {
  it('names the permission to grant over any other gap, since it is the one a reader can close', () => {
    expect(
      readNoticeOf([
        { what: 'files', refusal: 'rate_limited' },
        { what: 'checks', refusal: 'forbidden' },
      ]),
    ).toBe('pullRequestsChecksPermission');
  });

  it('says what GitHub did when every gap has one cause, and only that parts are missing when not', () => {
    expect(
      readNoticeOf([
        { what: 'files', refusal: 'rate_limited' },
        { what: 'reviews', refusal: 'rate_limited' },
      ]),
    ).toBe('pullRequestsSlowedDown');
    expect(
      readNoticeOf([
        { what: 'files', refusal: 'rate_limited' },
        { what: 'reviews', refusal: 'failed' },
      ]),
    ).toBe('pullRequestsIncomplete');
  });
});
