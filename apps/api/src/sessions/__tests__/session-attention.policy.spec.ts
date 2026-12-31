import { attentionBuckets } from '../domain/activity/session-attention.policy';

/**
 * What a console may book as time on a session. Regression: a browser whose
 * clock ran ahead, or a body built by hand, booking an hour that has not
 * begun, a bucket off the hour, or one hour twice in one write.
 */
describe('attentionBuckets', () => {
  const now = new Date('2026-12-04T10:20:00Z');
  const bucket = (hourStart: string, openSeconds = 60, attendedSeconds = 30) => ({
    hourStart,
    openSeconds,
    attendedSeconds,
  });

  it('keeps hours up to the current one', () => {
    expect(
      attentionBuckets(
        [bucket('2026-12-04T09:00:00Z'), bucket('2026-12-04T10:00:00Z', 1200, 600)],
        now,
      ),
    ).toEqual([
      { hourStart: new Date('2026-12-04T09:00:00Z'), openSeconds: 60, attendedSeconds: 30 },
      { hourStart: new Date('2026-12-04T10:00:00Z'), openSeconds: 1200, attendedSeconds: 600 },
    ]);
  });

  it.each([
    ['an hour that has not begun', '2026-12-04T11:00:00Z'],
    ['a time off the hour', '2026-12-04T09:30:00Z'],
  ])('refuses %s', (_case, hourStart) => {
    expect(() => attentionBuckets([bucket(hourStart)], now)).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
    );
  });

  it('refuses the same hour twice', () => {
    expect(() =>
      attentionBuckets(
        [bucket('2026-12-04T09:00:00Z'), bucket('2026-12-04T09:00:00.000+00:00')],
        now,
      ),
    ).toThrow(expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }));
  });
});
