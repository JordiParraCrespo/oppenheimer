import { BotTurnEntity } from '@oppenheimer/frontend-consumer';
import type { BotTurnStatus } from '@oppenheimer/shared/schemas/bot';
import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { trailMeta } from '../bot-transcript/lib/trail-meta';

/**
 * A finished turn's trail in words. What breaks this: a stopped turn that
 * does not say so first, or the quiet chat's view naming the model.
 */
const at = new Date('2026-11-10T08:00:00Z');
const turn = (status: BotTurnStatus) =>
  new BotTurnEntity('t1', status, 'glm', 'no-such-model', null, 10, 5, false, at, at, at);
const words = {
  t: ((key: string) => key.replace('bots.chat.', '')) as unknown as TFunction,
  locale: 'en-US',
};

describe('trailMeta', () => {
  it('says Stopped first, then the model and the tokens, in the full view', () => {
    const line = trailMeta('full', turn('cancelled'), words) ?? '';
    expect(line.startsWith('turn.stopped · ')).toBe(true);
    expect(line.endsWith('no-such-model · tokens')).toBe(true);
    expect(trailMeta('full', turn('completed'), words)).not.toContain('turn.stopped');
  });

  it('says Stopped alone, or nothing, in the quiet views', () => {
    expect(trailMeta('stopped', turn('cancelled'), words)).toBe('turn.stopped');
    expect(trailMeta('retry', turn('completed'), words)).toBeUndefined();
  });
});
