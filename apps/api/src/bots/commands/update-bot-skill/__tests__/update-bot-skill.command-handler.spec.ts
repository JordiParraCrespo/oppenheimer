import { randomUUID } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { Some } from 'oxide.ts';
import type { BotSkillRepositoryPort } from '../../../database/bot-skill.repository.port';
import { BotSkillEntity } from '../../../domain/bot-skill.entity';
import type { InstalledSkillOrigin } from '../../../domain/installed-skill.types';
import { UpdateBotSkillCommand } from '../update-bot-skill.command';
import { UpdateBotSkillCommandHandler } from '../update-bot-skill.command-handler';

/**
 * Whose a skill is after an edit: whoever rewords one written here, but an
 * installed skill stays the person's when the bot edits it at their ask. If
 * the bot's edit made it the bot's, the bot could change it unasked from then
 * on.
 */
const userId = randomUUID();
const scope: AccessScope = {
  userId,
  organizationId: randomUUID(),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

function setup(origin: Pick<InstalledSkillOrigin, 'installedById'> | null) {
  const skill = BotSkillEntity.createNew({
    organizationId: scope.organizationId as string,
    botId: randomUUID(),
    name: 'pdf-forms',
    description: 'Fills PDF forms.',
    body: 'Read the form.',
    actor: { kind: 'user', userId },
  });
  const skills = {
    findOneById: vi.fn<BotSkillRepositoryPort['findOneById']>(async () => Some(skill)),
    findOrigin: vi.fn(async () => origin as InstalledSkillOrigin | null),
    save: vi.fn<BotSkillRepositoryPort['save']>(async () => 'saved'),
  } satisfies Pick<BotSkillRepositoryPort, 'findOneById' | 'findOrigin' | 'save'>;
  const handler = new UpdateBotSkillCommandHandler(skills as unknown as BotSkillRepositoryPort);
  const botEdit = () =>
    handler.execute(
      new UpdateBotSkillCommand({
        scope,
        botId: skill.botId,
        skillId: skill.id,
        change: { body: 'Read the form, then fill it.' },
        author: 'bot',
      }),
    );
  return { skill, botEdit };
}

describe('UpdateBotSkillCommandHandler', () => {
  it('keeps an installed skill the person’s when the bot edits it', async () => {
    const { skill, botEdit } = setup({ installedById: userId });

    await botEdit();

    expect(skill.source).toBe('user');
  });

  it('makes a skill written here the bot’s when the bot rewords it', async () => {
    const { skill, botEdit } = setup(null);

    await botEdit();

    expect(skill.source).toBe('bot');
  });
});
