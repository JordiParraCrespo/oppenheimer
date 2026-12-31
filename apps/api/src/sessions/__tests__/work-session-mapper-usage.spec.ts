import { testId } from '../../__tests__/ids.spec-support';
import { SessionTurnMapper } from '../database/session-turn.mapper';
import { SessionTurnOrmEntity } from '../database/session-turn.orm-entity';
import { SessionUsageMapper } from '../database/session-usage.mapper';
import type { WorkSessionEntity } from '../domain/work-session.entity';

/**
 * `pg` returns `bigint` and `numeric` as strings, so a token count read off
 * `session_turn` or summed by the usage aggregate arrives as text. The turn and
 * usage mappers are the one place that turns it into a number (a cost stays
 * the decimal it is); a miss here would hand Stats
 * `"941" + "2250"` concatenated instead of added. The SQL that produces these
 * rows is covered by `session-usage.integration.spec.ts`.
 */
function storedTurn(overrides: Partial<SessionTurnOrmEntity> = {}): SessionTurnOrmEntity {
  return Object.assign(new SessionTurnOrmEntity(), {
    seq: 1,
    origin: 'automation',
    drive: 'headless',
    state: 'completed',
    prompt: 'Rename the flag',
    observedWorking: false,
    startedAt: new Date('2026-10-13T08:00:00Z'),
    endedAt: new Date('2026-10-13T08:05:00Z'),
    exitCode: 0,
    agentSessionId: null,
    result: null,
    failureDetail: null,
    costUsd: '0.183400',
    permissionDenials: 0,
    outputRef: null,
    model: 'claude-sonnet-4-5-20250929',
    inputTokens: '941',
    outputTokens: '2250',
    cacheReadTokens: '123456',
    cacheWriteTokens: '9876',
    ...overrides,
  });
}

describe('a stored turn’s usage', () => {
  it('reads bigint counts the driver returns as strings as numbers', () => {
    expect(SessionTurnMapper.toDomain(storedTurn())).toMatchObject({
      model: 'claude-sonnet-4-5-20250929',
      inputTokens: 941,
      outputTokens: 2250,
      cacheReadTokens: 123456,
      cacheWriteTokens: 9876,
      costUsd: '0.1834',
    });
  });

  it('keeps an unmeasured turn null rather than zero', () => {
    const turn = SessionTurnMapper.toDomain(
      storedTurn({
        model: null,
        inputTokens: null,
        outputTokens: null,
        cacheReadTokens: null,
        cacheWriteTokens: null,
      }),
    );
    expect(turn).toMatchObject({
      model: null,
      inputTokens: null,
      outputTokens: null,
      cacheReadTokens: null,
      cacheWriteTokens: null,
    });
  });

  it('reads a count past 2^53 as unmeasured instead of a rounded number', () => {
    expect(
      SessionTurnMapper.toDomain(storedTurn({ inputTokens: '9007199254740993' })).inputTokens,
    ).toBe(null);
  });
});

describe('a row of the weekly usage aggregate', () => {
  it('reads numeric sums and the count as numbers, and the cost as its decimal', () => {
    expect(
      SessionUsageMapper.toWeek({
        weekStart: '2026-10-12',
        projectId: testId('p-1'),
        model: 'claude-sonnet-4-5-20250929',
        inputTokens: '941',
        outputTokens: '2250',
        cacheReadTokens: '123456',
        cacheWriteTokens: '9876',
        costUsd: '0.183400',
        unreportedInputTokens: '41',
        unreportedOutputTokens: null,
        unreportedCacheReadTokens: '6',
        unreportedCacheWriteTokens: '0',
        turns: 2,
      }),
    ).toEqual({
      weekStart: '2026-10-12',
      projectId: 'p-1',
      model: 'claude-sonnet-4-5-20250929',
      inputTokens: 941,
      outputTokens: 2250,
      cacheReadTokens: 123456,
      cacheWriteTokens: 9876,
      costUsd: '0.1834',
      turns: 2,
      unreported: { inputTokens: 41, outputTokens: 0, cacheReadTokens: 6, cacheWriteTokens: 0 },
    });
  });

  it('reads a group of unmeasured turns as zero usage under a null model', () => {
    expect(
      SessionUsageMapper.toWeek({
        weekStart: '2026-10-12',
        projectId: testId('p-1'),
        model: null,
        inputTokens: null,
        outputTokens: null,
        cacheReadTokens: null,
        cacheWriteTokens: null,
        costUsd: null,
        turns: 3,
      }),
    ).toMatchObject({ model: null, inputTokens: 0, outputTokens: 0, costUsd: '0', turns: 3 });
  });
});

describe('the cost of a row of the weekly usage aggregate', () => {
  const costOf = (costUsd: unknown) =>
    SessionUsageMapper.toWeek({ projectId: testId('project-1'), costUsd }).costUsd;

  // What breaks this: a sum read as a number, which holds 17 digits at most.
  it('keeps every digit Postgres summed', () => {
    expect(costOf('9000999999990.999999')).toBe('9000999999990.999999');
    expect(costOf('0.000001')).toBe('0.000001');
  });

  it('reads nothing summed, and anything that is not a decimal, as 0', () => {
    expect(['0.000000', null, undefined, 'NaN'].map(costOf)).toEqual(['0', '0', '0', '0']);
  });
});

describe('a reported cost, stored as numeric(12,6)', () => {
  const stored = (costUsd: string | null) =>
    SessionTurnMapper.toPersistence({ organizationId: 'o-1', id: 's-1' } as WorkSessionEntity, {
      ...SessionTurnMapper.toDomain(storedTurn()),
      costUsd,
    }).costUsd;

  // Regression: `(0.0000005).toFixed(6)` is `0.000000`; the decimal is a half millionth.
  it('keeps six digits of the decimal the agent reported', () => {
    expect(
      ['0.42', '0', '0.0000005', '0.0000001', '0.0123455', '99999.123456'].map(stored),
    ).toEqual(['0.420000', '0.000000', '0.000001', '0.000000', '0.012346', '99999.123456']);
    expect(stored(null)).toBeNull();
  });
});
