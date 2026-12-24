import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConsoleEmailService } from './console-email.service';
import type {
  ActionEmailParams,
  EmailService,
  InvitationEmailParams,
  WelcomeEmailParams,
} from './email.service';
import { NodemailerEmailService } from './nodemailer-email.service';
import { ResendEmailService } from './resend-email.service';

/**
 * A deployment chooses who carries its mail, not what the mail says. What
 * breaks this: a send wired to another mail's template, a driver that adds a
 * sender or a subject of its own, or a new kind only some drivers deliver.
 */

const sendMail = vi.hoisted(() => vi.fn(async (_mail: unknown) => undefined));
vi.mock('nodemailer', () => ({ createTransport: () => ({ sendMail }) }));

const TO = 'ana@example.com';
const FROM = 'Oppenheimer <mail@example.com>';

const frame = (subject: string) => ({
  locale: 'es',
  subject,
  preview: `${subject} preview`,
  brandName: 'Oppenheimer',
  footer: 'The footer',
});
const action = (subject: string): ActionEmailParams => ({
  ...frame(subject),
  heading: `${subject} heading`,
  body: 'The body',
  actionLabel: 'Open',
  url: 'https://example.com/open',
  helperText: 'Helper',
  fallbackLabel: 'Or paste this',
  closingText: 'Bye',
});
const welcome: WelcomeEmailParams = {
  ...frame('Welcome'),
  eyebrow: 'Hello',
  heading: 'Welcome heading',
  greeting: 'Hi Ana',
  body: 'The body',
  supportText: 'Support',
  signoff: 'The team',
};
const invitation: InvitationEmailParams = {
  ...frame('Invitation'),
  heroLabel: 'Invited',
  heading: 'Invitation heading',
  body: 'The body',
  inviterInitials: 'AB',
  inviterLine: 'Ana invited you',
  roleLine: 'As a member',
  benefitsTitle: 'You get',
  benefits: ['One thing'],
  actionLabel: 'Join',
  url: 'https://example.com/join',
  expiryText: 'Expires soon',
  fallbackLabel: 'Or paste this',
  ignoreText: 'Ignore it',
};

const SENDS: readonly {
  subject: string;
  send: (service: EmailService) => Promise<void>;
  logged: string;
}[] = [
  {
    subject: 'Reset',
    send: (service) => service.sendPasswordReset(TO, action('Reset')),
    logged: `[PASSWORD RESET] To: ${TO} | Locale: es | URL: https://example.com/open`,
  },
  {
    subject: 'Verify',
    send: (service) => service.sendEmailVerification(TO, action('Verify')),
    logged: `[EMAIL VERIFICATION] To: ${TO} | Locale: es | URL: https://example.com/open`,
  },
  {
    subject: 'Welcome',
    send: (service) => service.sendWelcome(TO, welcome),
    logged: `[WELCOME] To: ${TO} | Locale: es`,
  },
  {
    subject: 'Invitation',
    send: (service) => service.sendInvitation(TO, invitation),
    logged: `[INVITATION] To: ${TO} | Locale: es | URL: https://example.com/join`,
  },
  {
    subject: 'Host paired',
    send: (service) => service.sendAction(TO, action('Host paired')),
    logged: `[ACTION] To: ${TO} | Subject: Host paired | Locale: es | URL: https://example.com/open`,
  },
];

const config = new ConfigService({ email: { from: FROM, resendApiKey: 're_test' } });

async function overSmtp(send: (service: EmailService) => Promise<void>): Promise<unknown> {
  sendMail.mockClear();
  await send(new NodemailerEmailService(config));
  expect(sendMail).toHaveBeenCalledOnce();
  return sendMail.mock.calls[0][0];
}

async function overResend(send: (service: EmailService) => Promise<void>): Promise<unknown> {
  const fetched = vi.fn(async (_url: string, _init: { body: string }) =>
    Response.json({ id: 'mail-1' }),
  );
  vi.stubGlobal('fetch', fetched);
  vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
  await send(new ResendEmailService(config));
  expect(fetched).toHaveBeenCalledOnce();
  return JSON.parse(fetched.mock.calls[0][1].body);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each(SENDS)('the $subject email', ({ subject, send, logged }) => {
  it('is the same mail over SMTP and Resend', async () => {
    const smtp = await overSmtp(send);

    expect(smtp).toEqual({
      from: FROM,
      to: TO,
      subject,
      html: expect.stringContaining(`${subject} heading`),
    });
    expect(await overResend(send)).toEqual(smtp);
  });

  it('is one line naming its link on the console driver', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

    await send(new ConsoleEmailService());

    expect(log.mock.calls).toEqual([[logged]]);
  });
});
