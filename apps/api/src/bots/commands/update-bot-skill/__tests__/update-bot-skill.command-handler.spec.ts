import { emptyScope } from '@oppenheimer/backend-authz';
import type { BotAuthor } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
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

const at = (revision: number) =>
  BotSkillEntity.create({
    id: 'skill-1',
    props: {
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      name: 'triage',
      description: 'Sorts new issues.',
      body: 'Label each issue.',
      userInvocable: true,
      modelInvocable: true,
      source: 'bot',
      pinned: false,
      archivedAt: null,
      lastUsedAt: null,
      revision,
    },
  });

/** A skill found at each of `reads` in turn, edited as a file. */
function setupFile(
  reads: Option<BotSkillEntity>[],
  outcome: Awaited<ReturnType<BotSkillRepositoryPort['save']>> = 'saved',
) {
  const skills = {
    findOneById: vi.fn<BotSkillRepositoryPort['findOneById']>(async () => reads.shift() ?? None),
    save: vi.fn<BotSkillRepositoryPort['save']>(async () => outcome),
  } satisfies Pick<BotSkillRepositoryPort, 'findOneById' | 'save'>;
  const handler = new UpdateBotSkillCommandHandler(botSkillRepositoryFake(skills), CLOCK);
  const edit = (baseRevision?: number) =>
    handler.execute(
      new UpdateBotSkillCommand({
        scope,
        botId: testId('bot-1'),
        skillId: 'skill-1',
        change: { body: 'Mine.' },
        baseRevision,
      }),
    );
  return { skills, edit };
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

/**
 * An edit over the revision the person read. What breaks this: words the bot
 * wrote meanwhile replaced by a person who never saw them, or a refusal that
 * does not say which revision the skill is at.
 */
describe('UpdateBotSkillCommandHandler, over a revision', () => {
  it('writes over the revision that was read, and asks the row for it', async () => {
    const { skills, edit } = setupFile([Some(at(3))]);
    await edit(3);
    expect(skills.save.mock.calls[0]?.[1]).toEqual({ revision: 3 });
  });

  it('writes nothing over a newer one, and says which it is', async () => {
    const { skills, edit } = setupFile([Some(at(4))]);
    const refused = await edit(3).catch((error: unknown) => error);
    expect(refused).toMatchObject({ code: 'BOTS_058', extensions: { revision: 4 } });
    expect(skills.save).not.toHaveBeenCalled();
  });

  it('says which revision won when both wrote at once', async () => {
    const { edit } = setupFile([Some(at(3)), Some(at(4))], 'changed');
    await expect(edit(3)).rejects.toMatchObject({
      code: 'BOTS_058',
      extensions: { revision: 4 },
    });
  });

  it('says the skill is gone when it was deleted meanwhile', async () => {
    const { edit } = setupFile([Some(at(3))], 'changed');
    await expect(edit(3)).rejects.toMatchObject({ code: 'BOTS_038' });
  });

  it('writes over any revision when none is given', async () => {
    const { skills, edit } = setupFile([Some(at(9))]);
    await edit();
    expect(skills.save.mock.calls[0]?.[1]).toBeUndefined();
  });
});
