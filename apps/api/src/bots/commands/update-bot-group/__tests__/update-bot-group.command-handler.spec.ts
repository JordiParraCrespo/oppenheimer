import { emptyScope } from '@oppenheimer/backend-authz';
import { None, Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import { CLOCK, NOW } from '../../../__tests__/bot-clock.spec-support';
import { botGroupRepositoryFake } from '../../../__tests__/bots-ports.spec-support';
import { BotGroupEntity } from '../../../domain/sidebar/bot-group.entity';
import { UpdateBotGroupCommand } from '../update-bot-group.command';
import { UpdateBotGroupCommandHandler } from '../update-bot-group.command-handler';

const scope = emptyScope(testId('user-1'), testId('org-1'));

function setup(stored: BotGroupEntity | null, outcome: 'saved' | 'name-taken' | 'missing') {
  const groups = botGroupRepositoryFake({
    findOneById: async () => (stored ? Some(stored) : None),
    save: async () => outcome,
  });
  const handler = new UpdateBotGroupCommandHandler(groups, CLOCK);
  const rename = (name: string) =>
    handler.execute(new UpdateBotGroupCommand({ scope, groupId: 'group-1', input: { name } }));
  return { groups, rename };
}

const ops = () => BotGroupEntity.createNew({ organizationId: testId('org-1'), name: 'Ops' });

describe('UpdateBotGroupCommandHandler', () => {
  it('saves the new name, dated by the clock', async () => {
    const group = ops();
    const { groups, rename } = setup(group, 'saved');
    await expect(rename('Research')).resolves.toBe(group.id);
    expect(groups.save).toHaveBeenCalledWith(group);
    expect(group).toMatchObject({ name: 'Research', updatedAt: NOW });
  });

  it('answers BOTS_003 for a group that is not there, or was deleted under the write', async () => {
    const gone = setup(null, 'saved');
    await expect(gone.rename('Research')).rejects.toMatchObject({ code: 'BOTS_003' });
    expect(gone.groups.save).not.toHaveBeenCalled();
    await expect(setup(ops(), 'missing').rename('Research')).rejects.toMatchObject({
      code: 'BOTS_003',
    });
  });

  it('refuses a name another group has', async () => {
    await expect(setup(ops(), 'name-taken').rename('Research')).rejects.toMatchObject({
      code: 'BOTS_004',
    });
  });
});
