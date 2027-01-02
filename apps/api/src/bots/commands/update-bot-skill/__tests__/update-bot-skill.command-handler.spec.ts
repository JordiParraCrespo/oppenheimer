import { emptyScope } from '@oppenheimer/backend-authz';
import type { BotAuthor } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import { CLOCK, NOW } from '../../../__tests__/bot-clock.spec-support';
import { botSkillRepositoryFake } from '../../../__tests__/bots-ports.spec-support';
import type { BotSkillRepositoryPort } from '../../../database/bot-skill.repository.port';
import { BotSkillEntity } from '../../../domain/skills/bot-skill.entity';
import { UpdateBotSkillCommand } from '../update-bot-skill.command';
import { UpdateBotSkillCommandHandler } from '../update-bot-skill.command-handler';

const scope = emptyScope(testId('user-1'), testId('org-1'));

const triage = () =>
  BotSkillEntity.createNew({
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    name: 'triage',
    description: 'Sort the inbox',
    body: 'Read, label.',
    actor: { kind: 'bot' },
  });

function setup(
  stored: BotSkillEntity | null,
  outcome: Awaited<ReturnType<BotSkillRepositoryPort['save']>> = 'saved',
) {
  const skills = botSkillRepositoryFake({
    findOneById: async () => (stored ? Some(stored) : None),
    save: async () => outcome,
  });
  const handler = new UpdateBotSkillCommandHandler(skills, CLOCK);
  const reword = (author?: BotAuthor) =>
    handler.execute(
      new UpdateBotSkillCommand({
        scope,
        botId: testId('bot-1'),
        skillId: 'skill-1',
        change: { body: 'Read, label, archive.' },
        author,
      }),
    );
  return { skills, reword };
}

describe('UpdateBotSkillCommandHandler', () => {
  it.each<[BotAuthor | undefined, BotAuthor]>([
    [undefined, 'user'],
    ['bot', 'bot'],
  ])('saves new words from %s as the %s, dated by the clock', async (author, source) => {
    const skill = triage();
    const { skills, reword } = setup(skill);
    await expect(reword(author)).resolves.toBe(skill.id);
    expect(skills.save).toHaveBeenCalledWith(skill, undefined);
    expect(skill).toMatchObject({ body: 'Read, label, archive.', source, updatedAt: NOW });
  });

  it('tells a skill that is gone, one whose name is taken and one that changed apart', async () => {
    const gone = setup(null);
    await expect(gone.reword()).rejects.toMatchObject({ code: 'BOTS_038' });
    expect(gone.skills.save).not.toHaveBeenCalled();
    await expect(setup(triage(), 'missing').reword()).rejects.toMatchObject({ code: 'BOTS_038' });
    await expect(setup(triage(), 'taken').reword()).rejects.toMatchObject({ code: 'BOTS_039' });
    await expect(setup(triage(), 'changed').reword()).rejects.toMatchObject({
      code: 'GENERIC.VERSION_CONFLICT',
    });
  });
});
