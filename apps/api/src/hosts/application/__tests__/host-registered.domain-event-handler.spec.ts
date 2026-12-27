import { ConfigService } from '@nestjs/config';
import { None, Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { queueFake } from '../../../__tests__/store-fakes.spec-support';
import { storedUser } from '../../../users/__tests__/user-rows.spec-support';
import { userRepositoryFake } from '../../../users/__tests__/users-ports.spec-support';
import { HostRegisteredDomainEventHandler } from '../event-handlers/host-registered.domain-event-handler';

const EVENT = {
  aggregateId: 'host-1',
  ownerUserId: 'user-1',
  publicKeyFingerprint: 'f'.repeat(64),
  name: 'Dev box',
  hostname: 'devbox.local',
  os: 'macos',
};

function handler(options: { owner?: boolean; frontendUrl?: string } = {}) {
  const users = userRepositoryFake({
    findOneById: async () => (options.owner === false ? None : Some(storedUser('user-1'))),
  });
  const queue = queueFake({ add: vi.fn().mockResolvedValue(undefined) });
  const frontendUrl =
    'frontendUrl' in options ? options.frontendUrl : 'https://app.oppenheimer.dev';
  const config = new ConfigService({ 'app.frontendUrl': frontendUrl });
  return { subject: new HostRegisteredDomainEventHandler(users, queue, config), queue, users };
}

describe('HostRegisteredDomainEventHandler', () => {
  it('queues one notice per host, to the owner, keyed so a redelivery is not a second email', async () => {
    const { subject, queue } = handler();

    await subject.handle(EVENT);

    expect(queue.add).toHaveBeenCalledWith(
      'host-paired',
      {
        to: 'user-1@example.com',
        userId: 'user-1',
        hostId: 'host-1',
        hostName: 'Dev box',
        hostname: 'devbox.local',
        os: 'macos',
        fingerprint: 'f'.repeat(64),
        url: 'https://app.oppenheimer.dev',
      },
      { jobId: 'host-paired-host-1' },
    );
    // BullMQ refuses a custom job id containing `:`, so the mock above would
    // pass a value the real queue throws on; hold the rule here.
    const [, , options] = vi.mocked(queue.add).mock.calls[0];
    expect(options?.jobId).not.toContain(':');
  });

  it('sends nothing when the owner is gone', async () => {
    const { subject, queue } = handler({ owner: false });
    await subject.handle(EVENT);
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('fails closed without a frontend URL: no job whose button goes nowhere', async () => {
    for (const frontendUrl of [undefined, '']) {
      const { subject, queue, users } = handler({ frontendUrl });
      await subject.handle(EVENT);
      expect(queue.add).not.toHaveBeenCalled();
      expect(users.findOneById).not.toHaveBeenCalled();
    }
  });
});
