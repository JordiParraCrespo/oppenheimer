import { describe, expect, it } from 'vitest';
import { cloudReportRefusal, readFirstPrompt } from '../domain/session-log-entry.factory';

/**
 * Which of the extension's reports, one a minute, says something the log does
 * not. A wrong answer fills the log, or never starts the clock on "waiting on you".
 */
const SEEN = new Date('2026-12-07T09:00:00Z');
const seen = (
  lastObservedState: 'working' | 'blocked' | 'done' | null,
  observedSince: Date | null = null,
) => ({ state: 'open' as const, lastObservedState, observedSince });

describe('cloudReportRefusal', () => {
  it('takes the first report, and a change of state', () => {
    expect(cloudReportRefusal(seen(null), 'running')).toBeNull();
    expect(cloudReportRefusal(seen('working', SEEN), 'done')).toBeNull();
  });

  it('refuses a repeat, but not the second report of waiting on the person', () => {
    expect(cloudReportRefusal(seen('working'), 'running')).toBe('repeat');
    expect(cloudReportRefusal(seen('blocked'), 'needs-input')).toBeNull();
    expect(cloudReportRefusal(seen('blocked', SEEN), 'needs-input')).toBe('repeat');
  });

  it('refuses any report on a closed session', () => {
    expect(cloudReportRefusal({ ...seen(null), state: 'resolved' }, 'running')).toBe('closed');
  });
});

/**
 * The first prompt read back for a create sent again. A wrong answer types an
 * empty task into the agent, or sends a host a file it cannot open.
 */
describe('readFirstPrompt', () => {
  it('reads the text with the images it names, and no image when none was named', () => {
    const image = { imageId: 'image-1', mediaType: 'image/png' };
    expect(readFirstPrompt({ text: 'Audit', images: [image] })).toStrictEqual({
      text: 'Audit',
      images: [image],
    });
    expect(readFirstPrompt({ text: '' })).toStrictEqual({ text: '', images: [] });
  });

  it.each([[null], [undefined], ['Audit'], [{}], [{ text: 7 }], [{ images: [] }]])(
    'answers none for %j, which carries no text',
    (payload) => {
      expect(readFirstPrompt(payload)).toBeNull();
    },
  );

  it.each([
    ['no object', 'image-1'],
    ['null', null],
    ['one with no id', { mediaType: 'image/png' }],
    ['one of a type this build does not know', { imageId: 'image-1', mediaType: 'image/x-odd' }],
    ['one with no type', { imageId: 'image-1' }],
  ])('drops an image that is %s, keeping the others', (_what, odd) => {
    const good = { imageId: 'image-2', mediaType: 'image/jpeg' };
    expect(readFirstPrompt({ text: 'Audit', images: [odd, { ...good, extra: 1 }] })).toStrictEqual({
      text: 'Audit',
      images: [good],
    });
  });

  it('names no image when the list is not one', () => {
    expect(readFirstPrompt({ text: 'Audit', images: 'image-1' })?.images).toEqual([]);
  });
});
