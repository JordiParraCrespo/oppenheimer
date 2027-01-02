import { emptyScope } from '@oppenheimer/backend-authz';
import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { testId } from '../../../../__tests__/ids.spec-support';
import { queryBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import {
  whatsappAccountRepositoryFake,
  whatsappDeviceFake,
} from '../../../__tests__/whatsapp-ports.spec-support';
import { WhatsappAccountEntity } from '../../../domain/whatsapp-account.entity';
import { WhatsappAccountResponseMapper } from '../../../dtos/whatsapp-account-response.mapper';
import { FindWhatsappAccountsHttpController } from '../find-whatsapp-accounts.http.controller';
import type { FindWhatsappAccountsQuery } from '../find-whatsapp-accounts.query';
import { FindWhatsappAccountsQueryHandler } from '../find-whatsapp-accounts.query-handler';

/**
 * A pairing number's QR code goes out while it can still be scanned, by the
 * clock of the query that read it. What breaks it: a code past its time drawn
 * as one to scan, or a good one held back.
 */
const EXPIRES = Time.fromDate(new Date('2026-12-01T12:00:20Z'));

describe('a pairing WhatsApp number’s answer', () => {
  it.each([
    ['shows its QR code until it expires', Duration.milliseconds(1), 'qr-1'],
    ['shows none from the instant it expires', Duration.milliseconds(0), null],
  ])('%s', async (_, before, qr) => {
    const account = WhatsappAccountEntity.link({
      organizationId: testId('org-1'),
      userId: testId('ana'),
      hostId: testId('host-1'),
      label: 'Spare',
    });
    const now = EXPIRES.subtract(before);
    account.report({ state: 'pairing', qr: 'qr-1', qrExpiresAt: EXPIRES.toDate() }, now.toDate());
    const handler = new FindWhatsappAccountsQueryHandler(
      whatsappAccountRepositoryFake({ findAllOwn: async () => [account] }),
      whatsappDeviceFake({ reach: () => 'online' }),
      new FakeClock(now),
    );

    const [answer] = await new FindWhatsappAccountsHttpController(
      queryBusFake((query: FindWhatsappAccountsQuery) => handler.execute(query)),
      new WhatsappAccountResponseMapper(),
    ).find(emptyScope(testId('ana'), testId('org-1')));

    expect(answer).toMatchObject({
      id: account.id,
      hostOnline: true,
      qr,
      qrExpiresAt: qr && EXPIRES.toISOString(),
    });
  });
});
