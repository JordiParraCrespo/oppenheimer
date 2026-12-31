import type { BotId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { testId } from '../../__tests__/ids.spec-support';
import { DeleteArtifactCommand } from '../commands/delete-artifact/delete-artifact.command';
import { DeleteArtifactCommandHandler } from '../commands/delete-artifact/delete-artifact.command-handler';
import { UnshareArtifactCommand } from '../commands/unshare-artifact/unshare-artifact.command';
import { UnshareArtifactCommandHandler } from '../commands/unshare-artifact/unshare-artifact.command-handler';
import { ArtifactEntity } from '../domain/artifact.entity';
import { artifactRepositoryFake } from './artifacts-ports.spec-support';

/**
 * Closing an artifact's public link, and deleting it. What breaks this: a bot closing the
 * link of a page another bot published, a page of another workspace answering anything but
 * not found, or a write that touched no row reported as done, which leaves a link the
 * person believes is closed open to anyone who has it. Synthetic data.
 */
function setup({ shared = true, found = true, written = true } = {}) {
  const artifact = ArtifactEntity.publish(testId('org-1'), testId('bot-1'), {
    title: 'Report',
    format: 'markdown',
    content: '# Report',
  });
  if (shared) artifact.share(null, new Date());
  const artifacts = artifactRepositoryFake({
    findOne: async () => (found ? Some(artifact) : None),
    saveUnshare: async () => written,
    delete: async () => written,
  });
  return {
    artifact,
    artifacts,
    unshare: (botId: BotId | null) =>
      new UnshareArtifactCommandHandler(artifacts).execute(
        new UnshareArtifactCommand({
          organizationId: testId('org-1'),
          artifactId: artifact.id,
          botId,
        }),
      ),
    remove: () =>
      new DeleteArtifactCommandHandler(artifacts).execute(
        new DeleteArtifactCommand({ organizationId: testId('org-1'), artifactId: artifact.id }),
      ),
  };
}

const NOT_FOUND = { code: 'ARTIFACTS_001' };

describe('unsharing an artifact', () => {
  it.each([
    ['the person', null],
    ['the bot that published it', testId<BotId>('bot-1')],
  ])('closes the link for %s', async (_who, botId) => {
    const { artifact, artifacts, unshare } = setup();
    await unshare(botId);
    expect(artifact.shareSlug).toBeNull();
    expect(artifacts.findOne).toHaveBeenCalledWith('org-1', artifact.id);
    expect(artifacts.saveUnshare).toHaveBeenCalledWith(artifact);
  });

  it("refuses another bot's page as not found, and leaves its link open", async () => {
    const { artifact, artifacts, unshare } = setup();
    await expect(unshare(testId('bot-2'))).rejects.toMatchObject(NOT_FOUND);
    expect(artifact.shareSlug).not.toBeNull();
    expect(artifacts.saveUnshare).not.toHaveBeenCalled();
  });

  it('writes nothing for a page that has no link', async () => {
    const { artifacts, unshare } = setup({ shared: false });
    await unshare(null);
    expect(artifacts.saveUnshare).not.toHaveBeenCalled();
  });

  it.each([
    ['is not in the workspace', { found: false }],
    ['went away before the write', { written: false }],
  ])('does not say it closed the link of a page that %s', async (_why, state) => {
    await expect(setup(state).unshare(null)).rejects.toMatchObject(NOT_FOUND);
  });
});

describe('deleting an artifact', () => {
  it('deletes the page of the workspace that asks', async () => {
    const { artifact, artifacts, remove } = setup();
    await remove();
    expect(artifacts.findOne).toHaveBeenCalledWith('org-1', artifact.id);
    expect(artifacts.delete).toHaveBeenCalledWith(artifact);
  });

  it('deletes nothing it cannot find in the workspace', async () => {
    const { artifacts, remove } = setup({ found: false });
    await expect(remove()).rejects.toMatchObject(NOT_FOUND);
    expect(artifacts.delete).not.toHaveBeenCalled();
  });
});
