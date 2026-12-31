import { testId } from '../../__tests__/ids.spec-support';
import { BotGroupEntity } from '../domain/sidebar/bot-group.entity';
import { NOW } from './bot-clock.spec-support';

describe('BotGroupEntity', () => {
  it('is renamed to the name trimmed, dated when it was, and never to a blank one', () => {
    const group = BotGroupEntity.createNew({ organizationId: testId('org-1'), name: 'Ops' });
    group.rename('  Research ', NOW);
    expect(group).toMatchObject({ name: 'Research', updatedAt: NOW });
    expect(() => group.rename('   ', NOW)).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
    );
  });
});
