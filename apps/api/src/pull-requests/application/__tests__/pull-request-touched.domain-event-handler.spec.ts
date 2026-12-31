import { describe, expect, it, vi } from 'vitest';
import { PullRequestTouchedDomainEvent } from '../../../github/domain/events/pull-request-touched.domain-event';
import {
  pullRequestRepositoryFake,
  pullRequestSyncJobsFake,
} from '../../__tests__/pull-requests-ports.spec-support';
import { PullRequestTouchedDomainEventHandler } from '../event-handlers/pull-request-touched.domain-event-handler';

/**
 * A webhook about a repository moves the stored queue of every workspace
 * that watches it, and of no other: a close at once, a change by reading the
 * pull request again once the burst has settled.
 */

function setup(organizations: string[]) {
  const pulls = {
    organizationsTrackingForSystem: vi.fn().mockResolvedValue(organizations),
    close: vi.fn().mockResolvedValue(true),
    numbersAtHeadForSystem: vi.fn().mockResolvedValue([8, 9]),
  };
  const jobs = { refresh: vi.fn().mockResolvedValue(undefined) };
  const handler = new PullRequestTouchedDomainEventHandler(
    pullRequestRepositoryFake(pulls),
    pullRequestSyncJobsFake(jobs),
  );
  return { handler, pulls, jobs };
}

const touch = {
  githubRepoId: 42,
  numbers: [7],
  moved: null,
  headSha: null,
  updatedAt: null,
};

/** Where `@OnEvent` records its listeners; `@nestjs/event-emitter` does not export the key. */
const EVENT_LISTENER_METADATA = 'EVENT_LISTENER_METADATA';

describe('a webhook about a watched repository', () => {
  it('lets a failure reach the outbox relay, which retries the delivery', () => {
    expect(
      Reflect.getMetadata(
        EVENT_LISTENER_METADATA,
        PullRequestTouchedDomainEventHandler.prototype.handle,
      ),
    ).toEqual([{ event: PullRequestTouchedDomainEvent.name, options: { suppressErrors: false } }]);
  });

  it('closes the pull request in every workspace watching it, guarded by GitHub’s time', async () => {
    const subject = setup(['org-a', 'org-b']);

    await subject.handler.handle({
      ...touch,
      kind: 'closed',
      updatedAt: '2026-12-19T10:00:00Z',
    });

    expect(subject.pulls.close.mock.calls).toEqual([
      ['org-a', 42, 7, new Date('2026-12-19T10:00:00Z')],
      ['org-b', 42, 7, new Date('2026-12-19T10:00:00Z')],
    ]);
    expect(subject.jobs.refresh).not.toHaveBeenCalled();
  });

  // A close that came before the first reconcile stored the row changed
  // nothing, and the reconcile then stored the pull request open.
  it('reads a closed pull request again where no row was stored for it yet', async () => {
    const subject = setup(['org-a', 'org-b']);
    subject.pulls.close.mockResolvedValueOnce(false);

    await subject.handler.handle({
      ...touch,
      kind: 'closed',
      updatedAt: '2026-12-19T10:00:00Z',
    });

    expect(subject.jobs.refresh.mock.calls).toEqual([['org-a', 42, 7, 5_000]]);
  });

  it('reads a changed pull request again after the burst, and a check after its cached answer is gone', async () => {
    const subject = setup(['org-a']);

    await subject.handler.handle({ ...touch, kind: 'changed', moved: 'pull' });
    await subject.handler.handle({ ...touch, kind: 'changed', numbers: [7, 8], moved: 'checks' });

    const [first, ...checks] = subject.jobs.refresh.mock.calls;
    expect(first).toEqual(['org-a', 42, 7, 5_000]);
    expect(checks).toEqual([
      ['org-a', 42, 7, 35_000],
      ['org-a', 42, 8, 35_000],
    ]);
  });

  it('throws a workspace’s failure to read its pull requests, for a redelivery', async () => {
    const subject = setup(['org-a']);
    subject.pulls.numbersAtHeadForSystem.mockRejectedValueOnce(new Error('the read timed out'));

    await expect(
      subject.handler.handle({ ...touch, kind: 'head', numbers: [], headSha: 'abc' }),
    ).rejects.toThrow('the read timed out');
  });

  it('closes nothing without a close and its time: it reads the pull request again', async () => {
    const subject = setup(['org-a']);

    await subject.handler.handle({ ...touch, kind: 'closed', moved: 'pull' });
    await subject.handler.handle({
      ...touch,
      kind: 'changed',
      moved: 'pull',
      updatedAt: '2026-12-19T10:00:00Z',
    });

    expect(subject.pulls.close).not.toHaveBeenCalled();
    expect(subject.jobs.refresh).toHaveBeenCalledTimes(2);
  });

  it('reads the numbers it was given when a status names no commit, or it was no status', async () => {
    const subject = setup(['org-a']);

    await subject.handler.handle({ ...touch, kind: 'head' });
    await subject.handler.handle({ ...touch, kind: 'changed', moved: 'pull', headSha: 'abc' });

    expect(subject.pulls.numbersAtHeadForSystem).not.toHaveBeenCalled();
    expect(subject.jobs.refresh.mock.calls.map((call) => call[2])).toEqual([7, 7]);
  });

  it('reads the pull requests a status’s commit heads', async () => {
    const subject = setup(['org-a']);

    await subject.handler.handle({ ...touch, kind: 'head', numbers: [], headSha: 'abc' });

    expect(subject.pulls.numbersAtHeadForSystem).toHaveBeenCalledWith('org-a', 42, 'abc');
    expect(subject.jobs.refresh.mock.calls.map((call) => call[2])).toEqual([8, 9]);
  });

  // Regression: the first failure ended the delivery, so the pull requests and
  // workspaces after it waited for the next reconcile.
  it('tries every pull request of every workspace, then throws the first failure for a redelivery', async () => {
    const subject = setup(['org-a', 'org-b', 'org-c']);
    subject.jobs.refresh.mockRejectedValueOnce(new Error('redis went away'));
    subject.pulls.numbersAtHeadForSystem
      .mockResolvedValueOnce([8, 9])
      .mockRejectedValueOnce(new Error('the read timed out'));

    await expect(
      subject.handler.handle({ ...touch, kind: 'head', numbers: [], headSha: 'abc' }),
    ).rejects.toThrow('redis went away');

    expect(subject.jobs.refresh.mock.calls.map(([org, , number]) => [org, number])).toEqual([
      ['org-a', 8],
      ['org-a', 9],
      ['org-c', 8],
      ['org-c', 9],
    ]);
  });

  it('touches nothing when no workspace watches the repository', async () => {
    const subject = setup([]);

    await subject.handler.handle({ ...touch, kind: 'changed', moved: 'review' });

    expect(subject.jobs.refresh).not.toHaveBeenCalled();
    expect(subject.pulls.close).not.toHaveBeenCalled();
  });
});
