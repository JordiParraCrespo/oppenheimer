import { AppError, FakeClock, Time } from '@oppenheimer/backend-core';
import type { BotId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import { flagEvaluatorFake } from '../../../../feature-flags/__tests__/feature-flags-ports.spec-support';
import { artifactRepositoryFake } from '../../../__tests__/artifacts-ports.spec-support';
import type { ArtifactRepositoryPort } from '../../../database/artifact.repository.port';
import { ArtifactEntity } from '../../../domain/artifact.entity';
import { ShareArtifactCommand } from '../share-artifact.command';
import { ShareArtifactCommandHandler } from '../share-artifact.command-handler';

/**
 * Sharing an artifact by public link: one link per page, kept while it is
 * shared, so two shares at once never hand out a link that opens nothing;
 * a bot shares only a page it published; a link never opens to a
 * version nobody decided on, whether the page changed after a bot's card was
 * approved or between the share's read and its write; and one approval opens
 * one link: run again (the approvals queue retries a job that died after the
 * share and before its result was saved), it never reopens a link the person
 * stopped since.
 */
const ID = '6f0c2b1e-8d4a-4f7e-9c1a-2b3d4e5f6a7b';

function artifact({
  botId = testId<BotId>('bot-1'),
  shareSlug = null as string | null,
  content = '# Deploys',
  shareApprovalIds = [] as string[],
} = {}) {
  return ArtifactEntity.create({
    id: ID,
    props: {
      organizationId: testId('org-1'),
      botId,
      title: 'Deploys',
      format: 'markdown',
      content,
      shareSlug,
      sharedAt: shareSlug ? new Date() : null,
      shareApprovalIds,
    },
  });
}

const NOW = new Date('2026-12-01T10:00:00Z');

function setup(
  reads: (ArtifactEntity | null)[],
  { won = true, off = [] as string[], stillOpen = true } = {},
) {
  const queue = [...reads];
  const artifacts = {
    findOne: vi.fn(async () => {
      const next = queue.shift() ?? null;
      return next ? Some(next) : None;
    }),
    saveShare: vi.fn(async (_artifact: ArtifactEntity) => won),
    saveShareApproval: vi.fn(async (_artifact: ArtifactEntity, _approvalId: string) => stillOpen),
  } satisfies Partial<ArtifactRepositoryPort>;
  const flags = { isEnabled: vi.fn((key: string) => !off.includes(key)) };
  const handler = new ShareArtifactCommandHandler(
    artifactRepositoryFake(artifacts),
    flagEvaluatorFake(flags),
    new FakeClock(Time.fromDate(NOW)),
  );
  const share = (
    botId: BotId | null = null,
    revision: string | null = null,
    approvalId: string | null = null,
  ) =>
    handler.execute(
      new ShareArtifactCommand({
        organizationId: testId('org-1'),
        artifactId: ID,
        botId,
        revision,
        approvalId,
      }),
    );
  return { artifacts, share };
}

const code = (error: unknown) => (error instanceof AppError ? error.code : error);

describe('ShareArtifactCommandHandler', () => {
  it('records the approval that opened the link', async () => {
    const { artifacts, share } = setup([artifact()]);

    await share(testId('bot-1'), null, 'approval-1');

    expect(artifacts.saveShare.mock.calls[0][0]).toMatchObject({
      shareApprovalIds: ['approval-1'],
      sharedAt: NOW,
    });
  });

  it('never reopens a link the person stopped when the same approval runs again', async () => {
    const { artifacts, share } = setup([artifact({ shareApprovalIds: ['approval-1'] })]);

    await expect(share(testId('bot-1'), null, 'approval-1').catch(code)).resolves.toBe(
      'ARTIFACTS_004',
    );
    expect(artifacts.saveShare).not.toHaveBeenCalled();
  });

  it('answers the same link when the same approval runs again while it is open', async () => {
    const { artifacts, share } = setup([
      artifact({ shareApprovalIds: ['approval-1'], shareSlug: 'q3Yx8vK2mP0aL7nR4tW9sB' }),
    ]);

    await expect(share(testId('bot-1'), null, 'approval-1')).resolves.toBe(
      'q3Yx8vK2mP0aL7nR4tW9sB',
    );
    expect(artifacts.saveShare).not.toHaveBeenCalled();
  });

  it('never reopens a link for an earlier approval once a later one shared the page', async () => {
    const { artifacts, share } = setup([
      artifact({ shareApprovalIds: ['approval-1', 'approval-2'] }),
    ]);

    await expect(share(testId('bot-1'), null, 'approval-1').catch(code)).resolves.toBe(
      'ARTIFACTS_004',
    );
    expect(artifacts.saveShare).not.toHaveBeenCalled();
  });

  it('records an approval that got back a link already open, so its retry stays spent', async () => {
    const { artifacts, share } = setup([artifact({ shareSlug: 'q3Yx8vK2mP0aL7nR4tW9sB' })]);

    await expect(share(testId('bot-1'), null, 'approval-1')).resolves.toBe(
      'q3Yx8vK2mP0aL7nR4tW9sB',
    );
    expect(artifacts.saveShareApproval).toHaveBeenCalledWith(expect.anything(), 'approval-1');
    expect(artifacts.saveShare).not.toHaveBeenCalled();
  });

  it('refuses an approval whose open link closed before it was recorded', async () => {
    const { share } = setup([artifact({ shareSlug: 'q3Yx8vK2mP0aL7nR4tW9sB' })], {
      stillOpen: false,
    });

    await expect(share(testId('bot-1'), null, 'approval-1').catch(code)).resolves.toBe(
      'ARTIFACTS_004',
    );
  });

  it('records nothing for the person sharing a page already shared', async () => {
    const { artifacts, share } = setup([artifact({ shareSlug: 'q3Yx8vK2mP0aL7nR4tW9sB' })]);

    await expect(share()).resolves.toBe('q3Yx8vK2mP0aL7nR4tW9sB');
    expect(artifacts.saveShareApproval).not.toHaveBeenCalled();
  });

  it('lets a new approval share a page an earlier one shared and the person stopped', async () => {
    const { artifacts, share } = setup([artifact({ shareApprovalIds: ['approval-1'] })]);

    await expect(share(testId('bot-1'), null, 'approval-2')).resolves.toMatch(
      /^[A-Za-z0-9_-]{22}$/,
    );
    expect(artifacts.saveShare.mock.calls[0][0].shareApprovalIds).toEqual([
      'approval-1',
      'approval-2',
    ]);
  });

  it('mints a 22-character address and stores it', async () => {
    const { artifacts, share } = setup([artifact()]);

    const slug = await share();

    expect(slug).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(artifacts.saveShare.mock.calls[0][0].shareSlug).toBe(slug);
  });

  it('answers the address a shared page already has, writing nothing', async () => {
    const { artifacts, share } = setup([artifact({ shareSlug: 'q3Yx8vK2mP0aL7nR4tW9sB' })]);

    await expect(share()).resolves.toBe('q3Yx8vK2mP0aL7nR4tW9sB');
    expect(artifacts.saveShare).not.toHaveBeenCalled();
  });

  it('hands out the winner’s address when another share of the same page landed first', async () => {
    const { share } = setup([artifact(), artifact({ shareSlug: 'WinnerWinnerWinner0123' })], {
      won: false,
    });

    await expect(share()).resolves.toBe('WinnerWinnerWinner0123');
  });

  it('refuses when a revision landed between the read and the write (ARTIFACTS_004)', async () => {
    const { share } = setup([artifact(), artifact({ content: '# Replaced by the bot' })], {
      won: false,
    });

    await expect(share().catch(code)).resolves.toBe('ARTIFACTS_004');
  });

  it('refuses a bot’s approved card once the page is another version (ARTIFACTS_004)', async () => {
    const approved = artifact().revision;
    const { artifacts, share } = setup([artifact({ content: '# Replaced after the card' })]);

    await expect(share(testId('bot-1'), approved).catch(code)).resolves.toBe('ARTIFACTS_004');
    expect(artifacts.saveShare).not.toHaveBeenCalled();
  });

  it.each([['artifacts'], ['artifact_sharing']])(
    'refuses while %s is off for the workspace (FLAG_003)',
    async (flag) => {
      const { artifacts, share } = setup([artifact()], { off: [flag] });

      await expect(share().catch(code)).resolves.toBe('FLAG_003');
      expect(artifacts.findOne).not.toHaveBeenCalled();
    },
  );

  it("refuses a bot another bot's page (ARTIFACTS_001), and lets the person share it", async () => {
    await expect(
      setup([artifact({ botId: testId('bot-2') })])
        .share(testId('bot-1'))
        .catch(code),
    ).resolves.toBe('ARTIFACTS_001');
    await expect(setup([artifact({ botId: testId('bot-2') })]).share(null)).resolves.toMatch(
      /^.{22}$/,
    );
  });

  it('answers not found for a page that is gone (ARTIFACTS_001)', async () => {
    await expect(setup([null]).share().catch(code)).resolves.toBe('ARTIFACTS_001');
  });
});
