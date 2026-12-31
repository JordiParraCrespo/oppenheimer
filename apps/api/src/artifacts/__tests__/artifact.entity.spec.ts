import { testId } from '../../__tests__/ids.spec-support';
import { ArtifactEntity } from '../domain/artifact.entity';

/**
 * What a page may hold. Postgres drops NUL, so a title or page of only NUL
 * and spaces would be stored empty and break the table's check: the entity
 * refuses it first, as it refuses an empty one.
 */
describe('ArtifactEntity', () => {
  it.each([
    ['an empty page', 'T', ''],
    ['a page of only NUL and spaces', 'T', '\u0000 \u0000'],
    ['a title of only NUL', '\u0000', '# Page'],
  ])('refuses %s', (_why, title, content) => {
    expect(() =>
      ArtifactEntity.publish(testId('org-1'), testId('bot-1'), {
        title,
        format: 'markdown',
        content,
      }),
    ).toThrow(expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }));
  });

  it('keeps a page with NUL among real words', () => {
    const artifact = ArtifactEntity.publish(testId('org-1'), testId('bot-1'), {
      title: 'Deploys',
      format: 'markdown',
      content: 'a\u0000b',
    });
    expect(artifact.content).toBe('a\u0000b');
  });
});
