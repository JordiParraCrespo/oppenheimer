import { Inject, Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import { retryOnVersionConflict, VersionConflictException } from '@oppenheimer/backend-ddd';
import {
  BOT_SKILL_BODY_MAX,
  BOT_SKILL_DESCRIPTION_MAX,
  BOT_SKILL_NAME_MAX,
  BOT_SKILL_NAME_PATTERN,
  BOT_SKILLS_MAX,
} from '@oppenheimer/shared';
import { z } from 'zod';
import { BOT_SKILL_REPOSITORY } from '../../../bots/bots.di-tokens';
import { CreateBotSkillCommand } from '../../../bots/commands/create-bot-skill/create-bot-skill.command';
import { DeleteBotSkillCommand } from '../../../bots/commands/delete-bot-skill/delete-bot-skill.command';
import { UpdateBotSkillCommand } from '../../../bots/commands/update-bot-skill/update-bot-skill.command';
import type { BotSkillRepositoryPort } from '../../../bots/database/bot-skill.repository.port';
import { BotErrors } from '../../../bots/domain/bots.errors';
import type { BotSkillEntity } from '../../../bots/domain/skills/bot-skill.entity';
import { FindBotSkillQuery } from '../../../bots/queries/find-bot-skill/find-bot-skill.query';
import { FindBotSkillsQuery } from '../../../bots/queries/find-bot-skills/find-bot-skills.query';
import {
  describeSkillUse,
  isBuiltInSkill,
  skillBlock,
  withBuiltInSkills,
} from '../../domain/skills/bot-skill.policy';
import type { BotBuiltInSkill } from '../../domain/skills/bot-skill.types';
import {
  isOppenheimersSkillName,
  oppenheimersSkillRefusal,
  patchSkillBody,
  skillAuthorNote,
  skillChangeAllowed,
  skillPatchRefusal,
  theirSkillRefusal,
} from '../../domain/skills/bot-skill-learning.policy';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';
import {
  type BotToolArea,
  type BotToolCallContext,
  type BotToolDefinition,
  BotToolRefusal,
  defineBotTool,
} from '../tools/bot-tool.factory';

/** How often a fix is made again over text that changed under it. */
const PATCH_ATTEMPTS = 3;

const skillName = z
  .string()
  .trim()
  .max(BOT_SKILL_NAME_MAX)
  .regex(BOT_SKILL_NAME_PATTERN)
  .describe(promptText('skills/tools.skill-name-skills-name-skills'));

/**
 * Its skills (from OpenClaw's skills and Grok Bot's saved skills): the bot
 * reads one when a request fits it, saves the way it did a task as one when the
 * person asks or the work was hard and will come again, and fixes one that
 * turned out wrong (Hermes Agent's learning loop). Every tool acts on the
 * turn's bot, its id the context's and never an input. Listed under Itself in
 * Settings → Permissions, beside its documents and memory.
 */
@Injectable()
export class BotSkillToolsFactory implements BotToolArea {
  readonly group = 'self' as const;

  constructor(
    private readonly queryBus: QueryBus,
    private readonly commandBus: CommandBus,
    @Inject(BOT_SKILL_REPOSITORY) private readonly skillRows: BotSkillRepositoryPort,
  ) {}

  definitions(): readonly BotToolDefinition[] {
    return [this.useSkill(), this.saveSkill(), this.patchSkill(), this.deleteSkill()];
  }

  private useSkill(): BotToolDefinition {
    return defineBotTool({
      name: 'use_skill',
      readOnly: true,
      scope: 'bots:read',
      description: promptText('skills/tools.use-skill'),
      input: z.strictObject({ name: skillName }),
      run: async (input, context) => {
        const skill = await this.skillToUse(context, input.name);
        if (!isBuiltInSkill(skill) && skill.archived) {
          return promptText('skills/tools.use-skill-archived', { name: skill.name });
        }
        if (!skill.modelInvocable) {
          return promptText('skills/tools.use-skill-read-skill-only', { name: skill.name });
        }
        if (!isBuiltInSkill(skill)) {
          await this.skillRows.markUsed(
            context.organizationId,
            context.botId,
            skill.name,
            new Date(),
          );
        }
        const read = `${describeSkillUse(skill)}\n\n${skillBlock(skill)}`;
        // Oppenheimer's own skills are product text: nothing for the bot to fix.
        return isBuiltInSkill(skill) ? read : `${read}\n\n${skillAuthorNote(skill.source)}`;
      },
    });
  }

  private saveSkill(): BotToolDefinition {
    return defineBotTool({
      name: 'save_skill',
      scope: 'bots:write',
      description: promptText('skills/tools.save-skill', {
        skillNameMax: String(BOT_SKILL_NAME_MAX),
        skillDescriptionMax: String(BOT_SKILL_DESCRIPTION_MAX),
        skillBodyMax: String(BOT_SKILL_BODY_MAX),
        skillsMax: String(BOT_SKILLS_MAX),
      }),
      input: z.strictObject({
        name: skillName,
        description: z
          .string()
          .trim()
          .min(1)
          .max(BOT_SKILL_DESCRIPTION_MAX)
          .describe(promptText('skills/tools.skill-name-one-sentence-what')),
        body: z
          .string()
          .trim()
          .min(1)
          .max(BOT_SKILL_BODY_MAX)
          .describe(promptText('skills/tools.save-skill-body')),
        user_invocable: z
          .boolean()
          .optional()
          .describe(promptText('skills/tools.save-skill-user-invocable')),
        model_invocable: z
          .boolean()
          .optional()
          .describe(promptText('skills/tools.save-skill-model-invocable')),
        asked_by_person: z
          .boolean()
          .optional()
          .describe(promptText('skills/tools.save-skill-asked-by-person')),
      }),
      run: async (input, context) => {
        const change = {
          name: input.name,
          description: input.description,
          body: input.body,
          userInvocable: input.user_invocable,
          modelInvocable: input.model_invocable,
        };
        const existing = (await this.skills(context)).find((skill) => skill.name === input.name);
        if (isOppenheimersSkillName(input.name, existing !== undefined)) {
          throw new BotToolRefusal(oppenheimersSkillRefusal(input.name, 'saved'));
        }
        if (
          existing &&
          !skillChangeAllowed({
            source: existing.source,
            askedByPerson: input.asked_by_person === true,
          })
        ) {
          throw new BotToolRefusal(theirSkillRefusal(existing.name, 'saved'));
        }
        if (existing) {
          await this.commandBus.execute(
            new UpdateBotSkillCommand({
              scope: context.owner,
              botId: context.botId,
              skillId: existing.id,
              // Saved again, an archived skill is in use again.
              change: existing.archived ? { ...change, archived: false } : change,
              author: 'bot',
            }),
          );
        } else {
          await this.commandBus.execute(
            new CreateBotSkillCommand({
              scope: context.owner,
              botId: context.botId,
              ...change,
              author: 'bot',
            }),
          );
        }
        const saved = await this.skill(context, input.name);
        const runs = [
          saved.userInvocable ? `the person runs it as /${saved.name}` : null,
          saved.modelInvocable ? promptText('skills/tools.save-skill-use-when-request') : null,
        ].filter(Boolean);
        return promptText('skills/tools.save-skill-skill-person-can', {
          existing: existing ? 'Updated' : 'Saved',
          name: saved.name,
          runs: runs.join('; '),
        });
      },
    });
  }

  private patchSkill(): BotToolDefinition {
    return defineBotTool({
      name: 'patch_skill',
      scope: 'bots:write',
      description: promptText('skills/tools.patch-skill', {
        skillBodyMax: String(BOT_SKILL_BODY_MAX),
      }),
      input: z.strictObject({
        name: skillName,
        old_text: z
          .string()
          .min(1)
          .max(BOT_SKILL_BODY_MAX)
          .describe(promptText('skills/tools.patch-skill-old-text')),
        new_text: z
          .string()
          .max(BOT_SKILL_BODY_MAX)
          .describe(promptText('skills/tools.patch-skill-new-text')),
        asked_by_person: z
          .boolean()
          .optional()
          .describe(promptText('skills/tools.patch-skill-asked-by-person')),
      }),
      // Fixed over the text just read; when that text changed meanwhile, over the new one.
      run: (input, context) =>
        retryOnVersionConflict(
          async () => {
            const own = (await this.skills(context)).find((skill) => skill.name === input.name);
            if (isOppenheimersSkillName(input.name, own !== undefined)) {
              throw new BotToolRefusal(oppenheimersSkillRefusal(input.name, 'changed'));
            }
            const skill = own ?? (await this.skill(context, input.name));
            const askedByPerson = input.asked_by_person === true;
            if (!skillChangeAllowed({ source: skill.source, askedByPerson })) {
              throw new BotToolRefusal(theirSkillRefusal(skill.name, 'changed'));
            }
            const patch = patchSkillBody(skill.body, input.old_text, input.new_text);
            if (!patch.ok) throw new BotToolRefusal(skillPatchRefusal(skill.name, patch.reason));
            await this.unlessChanged(skill, () =>
              this.commandBus.execute(
                new UpdateBotSkillCommand({
                  scope: context.owner,
                  botId: context.botId,
                  skillId: skill.id,
                  change: { body: patch.body },
                  author: 'bot',
                  expected: { body: skill.body, source: skill.source },
                }),
              ),
            );
            return promptText('skills/tools.patch-skill-fixed-skill-say', { name: skill.name });
          },
          { attempts: PATCH_ATTEMPTS },
        ),
    });
  }

  /** A write held to the text it was made from: refused as not found once that text changed. */
  private async unlessChanged(skill: { name: string }, write: () => Promise<unknown>) {
    try {
      await write();
    } catch (error) {
      if (error instanceof AppError && error.code === BotErrors.SKILL_NOT_FOUND.code) {
        throw new VersionConflictException(
          `Skill "${skill.name}" changed while it was being fixed`,
        );
      }
      throw error;
    }
  }

  private deleteSkill(): BotToolDefinition {
    return defineBotTool({
      name: 'delete_skill',
      scope: 'bots:write',
      description: promptText('skills/tools.delete-skill'),
      input: z.strictObject({ name: skillName }),
      run: async (input, context) => {
        const skill = await this.skill(context, input.name);
        await this.commandBus.execute(
          new DeleteBotSkillCommand({
            scope: context.owner,
            botId: context.botId,
            skillId: skill.id,
          }),
        );
        const left = await this.skills(context);
        return promptText('skills/tools.delete-skill-deleted-skill-have', {
          name: skill.name,
          leftCount: String(left.length),
        });
      },
    });
  }

  /** Every skill of the bot's, at most `BOT_SKILLS_MAX`: what "is there one by that name" reads. */
  private skills(context: BotToolCallContext): Promise<BotSkillEntity[]> {
    return this.queryBus.execute<FindBotSkillsQuery, BotSkillEntity[]>(
      new FindBotSkillsQuery({ scope: context.owner, botId: context.botId }),
    );
  }

  /**
   * The skill `use_skill` reads: the one that name means among every skill
   * the bot has (`withBuiltInSkills`), else the own skill's not-found.
   */
  private async skillToUse(
    context: BotToolCallContext,
    name: string,
  ): Promise<BotSkillEntity | BotBuiltInSkill> {
    const found = withBuiltInSkills(await this.skills(context)).find(
      (skill) => skill.name === name,
    );
    return found ?? this.skill(context, name);
  }

  private skill(context: BotToolCallContext, name: string): Promise<BotSkillEntity> {
    return this.queryBus.execute<FindBotSkillQuery, BotSkillEntity>(
      new FindBotSkillQuery({ scope: context.owner, botId: context.botId, skill: { name } }),
    );
  }
}
