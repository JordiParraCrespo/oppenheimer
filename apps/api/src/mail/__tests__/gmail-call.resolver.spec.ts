import { GmailCallResolver } from '../application/gmail-call.resolver';
import type { GmailConnectionRepositoryPort } from '../database/gmail-connection.repository.port';
import type { GmailConnectionEntity } from '../domain/gmail-connection.entity';
import type { GmailProviderPort } from '../infrastructure/gmail-provider.port';
import type { TokenSealerPort } from '../infrastructure/token-sealer.port';

describe('GmailCallResolver', () => {
  // What breaks this: the cause dropped, so the log never says whether Gmail stalled or hung up.
  it('keeps what kept Gmail from answering as the cause of its unavailable error', async () => {
    const calls = new GmailCallResolver(
      {} as GmailProviderPort,
      { open: () => 'refresh' } as unknown as TokenSealerPort,
      {} as GmailConnectionRepositoryPort,
    );
    const lost = new TypeError('terminated');
    await expect(
      calls.call({ id: 'connection-1' } as GmailConnectionEntity, () => Promise.reject(lost)),
    ).rejects.toMatchObject({ code: 'MAIL_007', cause: lost });
  });
});
