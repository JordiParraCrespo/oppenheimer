import { Injectable } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { OrganizationId } from '@oppenheimer/shared';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import type { WatchedSubjectsPort } from '../application/watched-subjects.port';
import { WatchedSubjectsRegistry } from '../application/watched-subjects.registry';
import { InboundEventsModule } from '../inbound-events.module';

/**
 * Mail and Slack learn here which accounts and channels a routine watches.
 * The regressions: an application wired without its reader answering "nobody",
 * which drops messages in silence, and a question losing the one subject it names.
 */
describe('WatchedSubjectsRegistry', () => {
  const only = { organizationId: testId<OrganizationId>('org-1'), subjectRef: 'app-1:C1' };
  const subject = { ...only, filters: [null], tracked: [] };

  it('passes the question to the contributed reader as it was asked', async () => {
    const findWatchedSubjects = vi.fn<WatchedSubjectsPort['findWatchedSubjects']>(async () => [
      subject,
    ]);
    @Injectable()
    class Reader implements WatchedSubjectsPort {
      findWatchedSubjects = findWatchedSubjects;
    }
    const app = await Test.createTestingModule({
      providers: [
        WatchedSubjectsRegistry,
        ...InboundEventsModule.contributeWatchedSubjects(Reader),
      ],
    }).compile();

    await expect(
      app.get(WatchedSubjectsRegistry).findWatchedSubjects('slack', only),
    ).resolves.toEqual([subject]);
    expect(findWatchedSubjects).toHaveBeenCalledExactlyOnceWith('slack', only);
  });

  it('fails when no module contributed a reader, rather than answer that nobody watches', async () => {
    await expect(new WatchedSubjectsRegistry().findWatchedSubjects('gmail')).rejects.toThrow(
      /No reader/,
    );
  });

  it('refuses a second reader at boot', () => {
    const registry = new WatchedSubjectsRegistry();
    registry.register({ findWatchedSubjects: async () => [] });
    expect(() => registry.register({ findWatchedSubjects: async () => [] })).toThrow(/Two readers/);
  });
});
