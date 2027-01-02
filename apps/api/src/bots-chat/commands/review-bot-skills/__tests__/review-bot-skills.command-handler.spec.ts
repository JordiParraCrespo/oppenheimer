/**
 * What a skill review writes. What breaks this: the reviewer's answer
 * written over a skill the person changed while the model was answering, or
 * a fix written over a body the person changed after the review read it, or
 * a save not marked as the bot's, so the next review could no longer change
 * it and the person could not tell who wrote it. Which answers are refused
 * is the policy's spec; whether the model answers well is the eval's.
 */

import { emptyScope } from '@oppenheimer/backend-authz';
import { VersionConflictException } from '@oppenheimer/backend-ddd';
import { testId } from '../../../../__tests__/ids.spec-support';
import { commandBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import { CreateBotSkillCommand } from '../../../../bots/commands/create-bot-skill/create-bot-skill.command';
import { UpdateBotSkillCommand } from '../../../../bots/commands/update-bot-skill/update-bot-skill.command';
import { BotSkillEntity } from '../../../../bots/domain/skills/bot-skill.entity';
import { botSkillReviewResolverFake } from '../../../__tests__/bots-chat-collaborators.spec-support';
import type { BotSkillReviewResolver } from '../../../application/skills/bot-skill-review.resolver';
import type { SkillReviewPlan } from '../../../domain/skills/bot-skill-review.policy';
import { ReviewBotSkillsCommand } from '../review-bot-skills.command';
import { ReviewBotSkillsCommandHandler } from '../review-bot-skills.command-handler';

const owner = emptyScope(testId('u1'), testId('o1'));
const command = new ReviewBotSkillsCommand({
  organizationId: testId('o1'),
  botId: testId('b1'),
  turnId: 't1',
});

function skill(source: 'bot' | 'user'): BotSkillEntity {
  return BotSkillEntity.create({
    id: 's1',
    props: {
      organizationId: testId('o1'),
      botId: testId('b1'),
      name: 'deploy-staging',
      description: 'Deploy to staging.',
      body: '1. Pull.\n2. Build.',
      userInvocable: true,
      modelInvocable: true,
      source,
      pinned: false,
      archivedAt: null,
      lastUsedAt: null,
      revision: 1,
    },
  });
}

function setup(plan: SkillReviewPlan, skillsNow: BotSkillEntity[]) {
  const reviewer = {
    review: vi.fn(async () => ({ plan, owner })),
    skills: vi.fn(async () => skillsNow),
  } satisfies Pick<BotSkillReviewResolver, 'review' | 'skills'>;
  const bus = { execute: vi.fn(async (_command: unknown) => undefined) };
  const handler = new ReviewBotSkillsCommandHandler(
    botSkillReviewResolverFake(reviewer),
    commandBusFake(bus.execute),
  );
  return { handler, bus };
}

const patch: SkillReviewPlan = {
  action: 'patch',
  skill: 'deploy-staging',
  oldText: '2. Build.',
  newText: '2. Build.\n3. Migrate.',
  why: '',
};

describe('ReviewBotSkillsCommandHandler', () => {
  it('fixes the skill as the bot', async () => {
    const { handler, bus } = setup(patch, [skill('bot')]);
    await handler.execute(command);
    const [sent] = bus.execute.mock.calls[0];
    expect(sent).toBeInstanceOf(UpdateBotSkillCommand);
    expect(sent).toMatchObject({
      skillId: 's1',
      author: 'bot',
      change: { body: '1. Pull.\n2. Build.\n3. Migrate.' },
    });
  });

  it('writes nothing when the person made the skill theirs while the model answered', async () => {
    const { handler, bus } = setup(patch, [skill('user')]);
    await handler.execute(command);
    expect(bus.execute).not.toHaveBeenCalled();
  });

  // What breaks this: a fix lost to a person's edit failing the job, which asks the model again.
  it('drops a fix whose skill changed as it was written', async () => {
    const { handler, bus } = setup(patch, [skill('bot')]);
    bus.execute.mockRejectedValue(new VersionConflictException('changed'));
    await expect(handler.execute(command)).resolves.toBeUndefined();
    expect(bus.execute).toHaveBeenCalledTimes(1);
  });

  it('saves a new skill as the bot', async () => {
    const { handler, bus } = setup(
      {
        action: 'save',
        skill: 'release-prep',
        description: 'Prep a release.',
        body: '1. Test.',
        why: '',
      },
      [skill('bot')],
    );
    await handler.execute(command);
    const [sent] = bus.execute.mock.calls[0];
    expect(sent).toBeInstanceOf(CreateBotSkillCommand);
    expect(sent).toMatchObject({ name: 'release-prep', author: 'bot' });
  });
});
