import { AppError } from '@oppenheimer/backend-core';
import { ARTIFACTS_PER_WORKSPACE_MAX, type BotId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import { artifactRepositoryFake } from '../../../__tests__/artifacts-ports.spec-support';
import type { ArtifactRepositoryPort } from '../../../database/artifact.repository.port';
import { ArtifactEntity } from '../../../domain/artifact.entity';
import { PublishArtifactCommand } from '../publish-artifact.command';
import { PublishArtifactCommandHandler } from '../publish-artifact.command-handler';

/**
 * `publish_artifact`: a new page takes a place under the workspace's cap, and
 * a revision reaches only a page the same bot published. A bot that could
 * name another bot's artifact id would otherwise rewrite that bot's page.
 */
function setup(stored: ArtifactEntity | null, { room = true, revised = true } = {}) {
  const artifacts = {
    insertWithin: vi.fn(async (_artifact: ArtifactEntity, _cap: number) => room),
    revise: vi.fn(async (_artifact: ArtifactEntity, _botId: string) => revised),
    findOne: vi.fn(async (_organizationId: string, _id: string) => (stored ? Some(stored) : None)),
  } satisfies Partial<ArtifactRepositoryPort>;
  const handler = new PublishArtifactCommandHandler(artifactRepositoryFake(artifacts));
  const publish = (botId: BotId, artifactId: string | null) =>
    handler.execute(
      new PublishArtifactCommand({
        organizationId: testId('org-1'),
        botId,
        artifactId,
        title: '  Deploys, week 47 ',
        format: 'markdown',
        content: '| Day | Deploys |\n| --- | --- |\n| Mon | 4 |',
      }),
    );
  return { artifacts, publish };
}

function storedBy(botId: BotId | null, shareSlug: string | null = null): ArtifactEntity {
  return ArtifactEntity.create({
    id: '6f0c2b1e-8d4a-4f7e-9c1a-2b3d4e5f6a7b',
    props: {
      organizationId: testId('org-1'),
      botId,
      title: 'Deploys',
      format: 'html',
      content: '<p>old</p>',
      shareSlug,
      sharedAt: shareSlug ? new Date() : null,
      shareApprovalIds: [],
    },
  });
}

const code = (error: unknown) => (error instanceof AppError ? error.code : error);

describe('PublishArtifactCommandHandler', () => {
  it('stores a new page under the workspace cap, its title trimmed', async () => {
    const { artifacts, publish } = setup(null);

    const result = await publish(testId('bot-1'), null);

    expect(result.revised).toBe(false);
    const [artifact, cap] = artifacts.insertWithin.mock.calls[0];
    expect(cap).toBe(ARTIFACTS_PER_WORKSPACE_MAX);
    expect(artifact).toMatchObject({ botId: 'bot-1', title: 'Deploys, week 47' });
    expect(artifact.id).toBe(result.artifactId);
  });

  it('refuses a new page once the workspace is full (ARTIFACTS_002)', async () => {
    const { publish } = setup(null, { room: false });

    await expect(publish(testId('bot-1'), null).catch(code)).resolves.toBe('ARTIFACTS_002');
  });

  it('replaces a page the same bot published, conditioned on that bot', async () => {
    const { artifacts, publish } = setup(storedBy(testId('bot-1')));

    const result = await publish(testId('bot-1'), '6f0c2b1e-8d4a-4f7e-9c1a-2b3d4e5f6a7b');

    expect(result).toEqual({
      artifactId: '6f0c2b1e-8d4a-4f7e-9c1a-2b3d4e5f6a7b',
      revised: true,
      unshared: false,
    });
    expect(artifacts.insertWithin).not.toHaveBeenCalled();
    const [artifact, botId] = artifacts.revise.mock.calls[0];
    expect(botId).toBe('bot-1');
    expect(artifact).toMatchObject({ format: 'markdown', title: 'Deploys, week 47' });
  });

  it("closes a shared page's public link when the page is replaced, so nothing new reaches it unapproved", async () => {
    const { artifacts, publish } = setup(storedBy(testId('bot-1'), 'q3Yx8vK2mP0aL7nR4tW9sB'));

    const result = await publish(testId('bot-1'), '6f0c2b1e-8d4a-4f7e-9c1a-2b3d4e5f6a7b');

    expect(result).toMatchObject({ revised: true, unshared: true });
    const [artifact] = artifacts.revise.mock.calls[0];
    expect(artifact).toMatchObject({ shareSlug: null, sharedAt: null });
  });

  it.each([
    ['another bot published it', storedBy(testId('bot-2'))],
    ['its bot was deleted', storedBy(null)],
    ['there is none in the workspace', null],
  ])('answers not found when %s (ARTIFACTS_001)', async (_why, stored) => {
    const { artifacts, publish } = setup(stored);

    await expect(
      publish(testId('bot-1'), '6f0c2b1e-8d4a-4f7e-9c1a-2b3d4e5f6a7b').catch(code),
    ).resolves.toBe('ARTIFACTS_001');
    expect(artifacts.revise).not.toHaveBeenCalled();
  });

  it('answers not found when the page is deleted between the read and the write', async () => {
    const { publish } = setup(storedBy(testId('bot-1')), { revised: false });

    await expect(
      publish(testId('bot-1'), '6f0c2b1e-8d4a-4f7e-9c1a-2b3d4e5f6a7b').catch(code),
    ).resolves.toBe('ARTIFACTS_001');
  });
});
