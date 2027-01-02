/**
 * What a skill curation writes. What breaks this: a merged-away skill archived
 * while the skill that should keep its steps could not be written (its steps
 * lost from use), the kept skill keeping an old last use and so archived as
 * unused next, a write made over a skill the person changed or pinned since
 * it was read, or a refusal that stops the rest of the curation. Which
 * skills are candidates and which merges are allowed is the policy's spec.
 */
import { Logger } from '@nestjs/common';
import { emptyScope } from '@oppenheimer/backend-authz';
import { VersionConflictException } from '@oppenheimer/backend-ddd';
import { testId } from '../../../../__tests__/ids.spec-support';
import { commandBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import { UpdateBotSkillCommand } from '../../../../bots/commands/update-bot-skill/update-bot-skill.command';
import { BotSkillEntity } from '../../../../bots/domain/skills/bot-skill.entity';
import { botSkillCurationResolverFake } from '../../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_AT, CALL_CLOCK } from '../../../__tests__/call-clock.spec-support';
import type {
  BotSkillCurationResolver,
  SkillCuration,
} from '../../../application/skills/bot-skill-curation.resolver';
import { CurateBotSkillsCommand } from '../curate-bot-skills.command';
import { CurateBotSkillsCommandHandler } from '../curate-bot-skills.command-handler';

const owner = emptyScope(testId('u1'), testId('o1'));
const command = new CurateBotSkillsCommand({ organizationId: testId('o1'), botId: testId('b1') });

function skill(name: string, lastUsedAt: Date | null = null, id = `id-${name}`): BotSkillEntity {
  return BotSkillEntity.create({
    id,
    createdAt: new Date('2026-09-01T00:00:00Z'),
    props: {
      organizationId: testId('o1'),
      botId: testId('b1'),
      name,
      description: `How to ${name}.`,
      body: `Steps for ${name}.`,
      userInvocable: true,
      modelInvocable: true,
      source: 'bot',
      pinned: false,
      archivedAt: null,
      lastUsedAt,
      revision: 1,
    },
  });
}

function setup(curation: Omit<SkillCuration, 'owner'>, refuse: string[] = []) {
  const curator = {
    curate: vi.fn(async () => ({ ...curation, owner })),
  } satisfies Pick<BotSkillCurationResolver, 'curate'>;
  const sent: UpdateBotSkillCommand[] = [];
  const bus = {
    execute: vi.fn(async (sentCommand: UpdateBotSkillCommand) => {
      if (refuse.includes(sentCommand.skillId)) throw new VersionConflictException('changed');
      sent.push(sentCommand);
    }),
  };
  const handler = new CurateBotSkillsCommandHandler(
    botSkillCurationResolverFake(curator),
    commandBusFake(bus.execute),
    CALL_CLOCK,
  );
  return { handler, sent, curator };
}

const web = skill('deploy-web', new Date('2026-11-20T00:00:00Z'));
const api = skill('deploy-api', new Date('2026-12-18T00:00:00Z'));
const stale = skill('stale');
const merge = {
  into: 'deploy-web',
  from: ['deploy-api'],
  description: 'Deploys.',
  body: 'Both.',
  why: '',
};

describe('CurateBotSkillsCommandHandler', () => {
  it('archives the unused, writes the kept skill, then archives what merged into it, each over what was read', async () => {
    const { handler, sent, curator } = setup({
      skills: [web, api, stale],
      unused: [stale],
      merges: [merge],
    });
    await handler.execute(command);
    expect(sent.map((each) => [each.skillId, each.change])).toEqual([
      ['id-stale', { archived: true }],
      [
        'id-deploy-web',
        { description: 'Deploys.', body: 'Both.', usedAt: new Date('2026-12-18T00:00:00Z') },
      ],
      ['id-deploy-api', { archived: true }],
    ]);
    // What is unused is decided at the same instant that each archive checks for a use since.
    expect(curator.curate).toHaveBeenCalledWith('o1', 'b1', CALL_AT);
    expect(sent[0].expected?.unusedSince).toEqual(CALL_AT);
    expect(sent.every((each) => each.author === 'bot')).toBe(true);
    expect(sent[1].expected).toEqual({
      body: 'Steps for deploy-web.',
      source: 'bot',
      pinned: false,
    });
    // The unused archive holds only while no turn used the skill since the read.
    expect(sent[0].expected?.unusedSince).toBeInstanceOf(Date);
    expect(sent[1].expected?.unusedSince).toBeUndefined();
  });

  it('archives nothing merged into a skill it could not write, and goes on with the rest', async () => {
    const { handler, sent } = setup(
      { skills: [web, api, stale], unused: [stale], merges: [merge] },
      ['id-deploy-web'],
    );
    await handler.execute(command);
    expect(sent.map((each) => each.skillId)).toEqual(['id-stale']);
  });

  it('logs a refused write by the skill’s id, never its name', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    // The name is the owner's words; here it is told apart from the id.
    const named = skill('payroll-for-ana', null, 'id-stale');
    const { handler } = setup({ skills: [named], unused: [named], merges: [] }, ['id-stale']);

    await handler.execute(command);

    expect(log.mock.calls).toStrictEqual([
      [{ message: 'A skill curation write was refused', botId: 'b1', skillId: 'id-stale' }],
      [{ message: "A bot's skills were curated", botId: 'b1', archived: 0, merged: 0 }],
    ]);
    log.mockRestore();
  });
});
