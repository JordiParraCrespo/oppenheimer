import { describe, expect, it } from 'vitest';
import { gmailMessageLink } from '../domain/gmail-link.policy';

describe('gmailMessageLink', () => {
  // Regression: a `+` in the address, left as it is, reads as a space and Gmail opens another account.
  it('opens the message in the account it belongs to, both escaped', () => {
    expect(gmailMessageLink('ana+work@example.com', '18f/a')).toBe(
      'https://mail.google.com/mail/?authuser=ana%2Bwork%40example.com#all/18f%2Fa',
    );
  });
});
