import { systemClock } from '@oppenheimer/backend-core';
import { vi } from 'vitest';
import { memoryCacheFake } from '../../__tests__/cache-fake.spec-support';
import { fakeOf } from '../../__tests__/port-fake.spec-support';
import { GmailCallResolver } from '../application/gmail-call.resolver';
import { GmailConnectStateResolver } from '../application/gmail-connect-state.resolver';
import { MailComposeResolver } from '../application/mail-compose.resolver';
import {
  gmailConnectionRepositoryFake,
  gmailProviderFake,
  tokenSealerFake,
} from './mail-ports.spec-support';

/**
 * The mail module's own collaborators as typed fakes. Each is the real class
 * over throwing dependencies, with every public method replaced by the spec's
 * answer; a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export function gmailCallResolverFake(answers: Partial<GmailCallResolver> = {}) {
  const fake = fakeOf<GmailCallResolver>('GmailCallResolver');
  return fake.track(
    Object.assign(
      new GmailCallResolver(
        gmailProviderFake(),
        tokenSealerFake(),
        gmailConnectionRepositoryFake(),
        systemClock,
      ),
      {
        activeConnection: vi.fn(answers.activeConnection ?? fake.unexpected('activeConnection')),
        call: answers.call ?? fake.unexpected('call'),
      },
    ),
  );
}

export function mailComposeResolverFake(answers: Partial<MailComposeResolver> = {}) {
  const fake = fakeOf<MailComposeResolver>('MailComposeResolver');
  return fake.track(
    Object.assign(new MailComposeResolver(gmailCallResolverFake()), {
      plan: vi.fn(answers.plan ?? fake.unexpected('plan')),
      planDraft: vi.fn(answers.planDraft ?? fake.unexpected('planDraft')),
      build: vi.fn(answers.build ?? fake.unexpected('build')),
      deliver: vi.fn(answers.deliver ?? fake.unexpected('deliver')),
    }),
  );
}

export function gmailConnectStateResolverFake(answers: Partial<GmailConnectStateResolver> = {}) {
  const fake = fakeOf<GmailConnectStateResolver>('GmailConnectStateResolver');
  return fake.track(
    Object.assign(new GmailConnectStateResolver(memoryCacheFake()), {
      mint: vi.fn(answers.mint ?? fake.unexpected('mint')),
      redeem: vi.fn(answers.redeem ?? fake.unexpected('redeem')),
    }),
  );
}
