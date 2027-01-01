import { describe, expect, it } from 'vitest';
import { takeMeterReports } from '../domain/usage/session-meter.policy';

const hour = 1796382000;
const event = (idempotencyKey: string, kind: string, payload: string) => ({
  idempotencyKey,
  kind,
  payload,
  occurredAt: '2026-12-04T10:00:00Z',
});
const bucket = (messages: number, output: number) => ({
  source: 'conv-1',
  hour,
  model: 'claude-opus-5-5',
  messages,
  inputTokens: 1,
  outputTokens: output,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
});

/**
 * Usage reports leave the batch before the session's log sees it; one that
 * does not parse is refused; a bucket named twice is one row at the greatest
 * of each count. Regression: a report a minute in the session's log, a
 * malformed report resent for ever, or an upsert that fails on touching a
 * row twice and loses the whole report.
 */
describe('takeMeterReports', () => {
  it('takes the usage reports out of the batch and refuses one that does not parse', () => {
    const { reports, rest } = takeMeterReports([
      event('k1', 'prompt.first', '{"text":"hi"}'),
      event('k2', 'usage.reported', JSON.stringify({ tokens: [bucket(1, 5)] })),
      event('k3', 'usage.reported', '{"tokens":[{"hour":7}]}'),
    ]);
    expect(rest.map((e) => e.idempotencyKey)).toEqual(['k1']);
    expect(reports).toEqual([
      {
        idempotencyKey: 'k2',
        payload: { counting: 1, tokens: [bucket(1, 5)], tools: [], limits: [] },
      },
      { idempotencyKey: 'k3', refused: 'not a usage report' },
    ]);
  });

  it('folds a bucket named twice into one at the greatest of each count', () => {
    const tool = { source: 'conv-1', hour, tool: 'Bash' };
    const { reports } = takeMeterReports([
      event(
        'k1',
        'usage.reported',
        JSON.stringify({
          tokens: [bucket(2, 5), bucket(1, 9)],
          tools: [
            { ...tool, calls: 2, errors: 1 },
            { ...tool, calls: 3 },
          ],
        }),
      ),
    ]);
    expect(reports).toEqual([
      {
        idempotencyKey: 'k1',
        payload: {
          counting: 1,
          tokens: [bucket(2, 9)],
          tools: [{ ...tool, calls: 3, errors: 1 }],
          limits: [],
        },
      },
    ]);
  });

  // Breaks when a count an older runner leaves out is taken for zero, or hides one that was sent.
  it.each([
    [undefined, 1, { errors: 1 }],
    [1, 2, { errors: 2 }],
    [2, 1, { errors: 2 }],
    [undefined, undefined, {}],
  ])('keeps the greatest errors of a tool named twice, %s then %s', (first, second, kept) => {
    const tool = { source: 'conv-1', hour, tool: 'Bash', calls: 3 };
    const tools = [
      { ...tool, errors: first },
      { ...tool, errors: second },
    ];
    const { reports } = takeMeterReports([
      event('k1', 'usage.reported', JSON.stringify({ tools })),
    ]);
    expect(reports).toMatchObject([{ payload: { tools: [{ ...tool, ...kept }] } }]);
    expect(reports[0]).toHaveProperty('payload.tools.0', { ...tool, ...kept });
  });
});
