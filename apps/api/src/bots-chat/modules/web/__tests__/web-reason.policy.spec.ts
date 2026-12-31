import { describe, expect, it } from 'vitest';
import { promptText } from '../../../domain/tools/bot-prompt-text.policy';
import { whatHappened } from '../domain/web-reason.policy';

/**
 * Why a page or an image was not had, as the person reads it. What breaks
 * this: the advice each reason gives the bot ("Say so, and look for…") shown
 * to the person as the reason, or a dot inside a name cutting the sentence.
 */
describe('whatHappened', () => {
  it.each([
    [
      promptText('web/tools.page-reason', { contentType: 'application/pdf' }),
      'Not a text page (application/pdf); it was not read.',
    ],
    [
      promptText('web/tools.resolve-reason-name-does-resolve', { host: 'shop.acme.example' }),
      'The name shop.acme.example does not resolve.',
    ],
    [
      promptText('web/tools.resolve-reason-address-public-internet'),
      'That address is not on the public internet.',
    ],
    [
      promptText('web/tools.fetch-image-reason', { maxBytes: '5242880' }),
      'The image is larger than 5242880 bytes.',
    ],
    ['The address answered 404.', 'The address answered 404.'],
    ['fetch failed', 'fetch failed'],
  ])('keeps of %j what happened', (reason, said) => {
    expect(whatHappened(reason)).toBe(said);
  });
});
