import { MailErrors } from '../domain/mail.errors';
import { provesUnsent, sendAnswerLeavesOpen } from '../domain/mail-send.policy';

/**
 * Whether a send that failed may have gone. What breaks it: a mail Gmail may
 * have taken called failed, so somebody sends it twice, or a refusal called
 * unconfirmed, so a mail that never went is never sent again.
 */
describe('sendAnswerLeavesOpen', () => {
  it.each([
    ['no status known', null, true],
    ['the last of the refusals', 499, false],
    ['the first of Gmail’s own faults', 500, true],
    ['Gmail unavailable', 503, true],
  ])('%s', (_, status, open) => {
    expect(sendAnswerLeavesOpen(status)).toBe(open);
  });
});

describe('provesUnsent', () => {
  it.each([
    ['a send Gmail never confirmed', MailErrors.SEND_UNCONFIRMED.code, false],
    ['Gmail unavailable before the send', MailErrors.GMAIL_UNAVAILABLE.code, true],
    ['Gmail’s quota', MailErrors.GMAIL_RATE_LIMITED.code, true],
    ['a grant that is gone', MailErrors.GMAIL_NOT_CONNECTED.code, true],
    ['a failure with no code', undefined, true],
  ])('%s', (_, code, unsent) => {
    expect(provesUnsent(code)).toBe(unsent);
  });
});
