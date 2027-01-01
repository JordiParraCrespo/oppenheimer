import { None, Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import { artifactRepositoryFake } from '../../../__tests__/artifacts-ports.spec-support';
import { ArtifactEntity } from '../../../domain/artifact.entity';
import { DeleteArtifactCommand } from '../delete-artifact.command';
import { DeleteArtifactCommandHandler } from '../delete-artifact.command-handler';

/**
 * Deleting an artifact. What breaks this: a page of another workspace answering anything
 * but not found, or a delete that touched no row reported as done. Synthetic data.
 */
function setup({ found = true, written = true } = {}) {
  const artifact = ArtifactEntity.publish(testId('org-1'), testId('bot-1'), {
    title: 'Report',
    format: 'markdown',
    content: '# Report',
  });
  artifact.share(null, new Date());
  const artifacts = artifactRepositoryFake({
    findOne: async () => (found ? Some(artifact) : None),
    delete: async () => written,
  });
  const remove = () =>
    new DeleteArtifactCommandHandler(artifacts).execute(
      new DeleteArtifactCommand({ organizationId: testId('org-1'), artifactId: artifact.id }),
    );
  return { artifact, artifacts, remove };
}

describe('deleting an artifact', () => {
  it('deletes the page of the workspace that asks', async () => {
    const { artifact, artifacts, remove } = setup();
    await remove();
    expect(artifacts.findOne).toHaveBeenCalledWith('org-1', artifact.id);
    expect(artifacts.delete).toHaveBeenCalledWith(artifact);
  });

  it('deletes nothing it cannot find in the workspace', async () => {
    const { artifacts, remove } = setup({ found: false });
    await expect(remove()).rejects.toMatchObject({ code: 'ARTIFACTS_001' });
    expect(artifacts.delete).not.toHaveBeenCalled();
  });

  it('does not say it deleted a page that went away before the write', async () => {
    await expect(setup({ written: false }).remove()).rejects.toMatchObject({
      code: 'ARTIFACTS_001',
    });
  });
});
