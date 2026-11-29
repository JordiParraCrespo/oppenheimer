import { AppError } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import type { ArtifactRepositoryPort } from '../../../database/artifact.repository.port';
import { ArtifactEntity } from '../../../domain/artifact.entity';
import { ShareArtifactCommand } from '../share-artifact.command';
import { ShareArtifactCommandHandler } from '../share-artifact.command-handler';

/**
 * Sharing an artifact by public link: one link per page, kept while it is
 * shared, so two shares at once never hand out a link that opens nothing;
 * and a bot shares only a page it published.
 */
const ID = '6f0c2b1e-8d4a-4f7e-9c1a-2b3d4e5f6a7b';

function artifact({ botId = 'bot-1', shareSlug = null as string | null } = {}) {
  return ArtifactEntity.create({
    id: ID,
    props: {
      organizationId: 'org-1',
      botId,
      title: 'Deploys',
      format: 'markdown',
      content: '# Deploys',
      shareSlug,
      sharedAt: shareSlug ? new Date() : null,
    },
  });
}

function setup(reads: (ArtifactEntity | null)[], won = true) {
  const queue = [...reads];
  const artifacts = {
    findOne: vi.fn(async () => {
      const next = queue.shift() ?? null;
      return next ? Some(next) : None;
    }),
    saveShare: vi.fn(async (_artifact: ArtifactEntity) => won),
  } satisfies Partial<ArtifactRepositoryPort>;
  const handler = new ShareArtifactCommandHandler(artifacts as unknown as ArtifactRepositoryPort);
  const share = (botId: string | null = null) =>
    handler.execute(new ShareArtifactCommand({ organizationId: 'org-1', artifactId: ID, botId }));
  return { artifacts, share };
}

const code = (error: unknown) => (error instanceof AppError ? error.code : error);

describe('ShareArtifactCommandHandler', () => {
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

  it('hands out the winner’s address when another share landed first', async () => {
    const { share } = setup([artifact(), artifact({ shareSlug: 'WinnerWinnerWinner0123' })], false);

    await expect(share()).resolves.toBe('WinnerWinnerWinner0123');
  });

  it("refuses a bot another bot's page (ARTIFACTS_001), and lets the person share it", async () => {
    await expect(
      setup([artifact({ botId: 'bot-2' })])
        .share('bot-1')
        .catch(code),
    ).resolves.toBe('ARTIFACTS_001');
    await expect(setup([artifact({ botId: 'bot-2' })]).share(null)).resolves.toMatch(/^.{22}$/);
  });

  it('answers not found for a page that is gone (ARTIFACTS_001)', async () => {
    await expect(setup([null]).share().catch(code)).resolves.toBe('ARTIFACTS_001');
  });
});
