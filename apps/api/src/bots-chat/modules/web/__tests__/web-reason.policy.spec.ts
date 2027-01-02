import { describe, expect, it } from 'vitest';
import { causeOf, causeWords } from '../../../domain/messages/bot-step-cause.policy';
import { sharedCause } from '../domain/web-reason.policy';

/**
 * Why none of several pages was had, as the person reads it. What breaks this:
 * one page's reason given for pages that failed for another, or a call with
 * one page counted as "none of the 1".
 */
describe('sharedCause', () => {
  const gone = causeOf('addressAnswered', { status: '404' });
  const down = causeOf('addressAnswered', { status: '503' });

  it.each([
    ['one page', [gone], 'The address answered 404.'],
    [
      'two that failed alike',
      [gone, gone],
      'None of the 2 pages was read: The address answered 404.',
    ],
    ['two that did not', [gone, down], 'None of the 2 pages was read'],
  ])('says of %s why it was not read', (_which, causes, said) => {
    const cause = sharedCause(causes, 'pages');
    expect(cause && causeWords(cause)).toBe(said);
  });

  it('has nothing to say when nothing was asked for', () => {
    expect(sharedCause([], 'images')).toBeNull();
  });
});
