import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { type AccessScope, requireTenant } from '@oppenheimer/backend-authz';
import { AppError, Clock, requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import type { HostAccessPort } from '../../../hosts/application/access/host-access.port';
import { HostErrors } from '../../../hosts/domain/hosts.errors';
import { HOST_ACCESS } from '../../../hosts/hosts.di-tokens';
import { BotGroupNotFoundError, BotNotFoundError } from '../../application/bot-errors.factory';
import {
  BOT_DOCUMENT_REPOSITORY,
  BOT_REPOSITORY,
  BOT_SKILL_REPOSITORY,
} from '../../bots.di-tokens';
import type { BotRepositoryPort } from '../../database/bot.repository.port';
import type { BotDocumentRepositoryPort } from '../../database/bot-document.repository.port';
import type { BotSkillRepositoryPort } from '../../database/bot-skill.repository.port';
import { BotEntity } from '../../domain/bot.entity';
import { userActor } from '../../domain/bot.types';
import {
  avatarColorFor,
  soulForDuplicate,
  uniqueBotName,
} from '../../domain/creation/bot-naming.policy';
import { BotDocumentEntity } from '../../domain/documents/bot-document.entity';
import { DuplicateBotCommand } from './duplicate-bot.command';

/**
 * A copy of a bot, right after it in its group: its name numbered ("Feynman 2"),
 * on the colour `avatarColorFor` gives, with its description, face, home host (while the
 * caller may still use it), engine, level, learning and sections, its `SOUL.md` and `INSTRUCTIONS.md` as they are
 * now (each at revision 1, written by the caller), its skills, and its own tool
 * decisions and approval rules, so the copy asks wherever the source asks. Its chat,
 * memory, routines, grants for one subject and the channels it answers on stay the
 * source's. All of it is one write.
 */
@CommandHandler(DuplicateBotCommand)
export class DuplicateBotCommandHandler
  implements ICommandHandler<DuplicateBotCommand, AggregateID>
{
  constructor(
    @Inject(BOT_REPOSITORY)
    private readonly bots: BotRepositoryPort,
    @Inject(BOT_DOCUMENT_REPOSITORY)
    private readonly documents: BotDocumentRepositoryPort,
    @Inject(BOT_SKILL_REPOSITORY)
    private readonly skills: BotSkillRepositoryPort,
    @Inject(HOST_ACCESS)
    private readonly hosts: HostAccessPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: DuplicateBotCommand): Promise<AggregateID> {
    const { scope } = command;
    requireTenant(scope);
    const source = requireFound(
      await this.bots.findOneById(scope, command.botId),
      BotNotFoundError,
    );
    const [documents, skills, taken] = await Promise.all([
      this.documents.findAll(scope, source.id),
      this.skills.findAll(scope, source.id),
      this.bots.namesIn(scope),
    ]);
    const copyName = uniqueBotName(source.name, taken);
    const copy = BotEntity.duplicateOf(source, {
      createdByUserId: scope.userId,
      homeHostId: await this.usableHost(scope, source.homeHostId),
      name: copyName,
      avatarColor: avatarColorFor(copyName, taken.length),
    });
    const contentOf = (name: string) =>
      documents.find((document) => document.name === name)?.content;
    const soul = contentOf('soul');
    const firstDocuments = BotDocumentEntity.firstOf(
      copy,
      userActor(scope.userId),
      {
        soul:
          soul === undefined ? undefined : soulForDuplicate({ name: source.name, soul }, copy.name),
        instructions: contentOf('instructions'),
      },
      this.clock.now().toDate(),
    );
    const outcome = await this.bots.insert(copy, firstDocuments, {
      skills: skills.map((skill) => skill.copyFor(copy.id)),
      copyOf: source.id,
    });
    if (outcome === 'group-missing') throw new BotGroupNotFoundError();
    // With no key and no creating bot, all that is left is the source deleted under the copy.
    if (outcome !== 'saved') {
      throw new BotNotFoundError({ detail: `Bot ${source.id} was deleted while it was copied` });
    }
    return copy.id;
  }

  /**
   * The source's home host while the caller may still put work on it; none once it
   * was unpaired or its grant revoked, which the source keeps until its owner picks
   * another, so the copy starts without one instead of being refused.
   */
  private async usableHost(scope: AccessScope, hostId: string | null): Promise<string | null> {
    if (!hostId) return null;
    try {
      await this.hosts.assertUsable(scope, hostId);
      return hostId;
    } catch (error) {
      if (error instanceof AppError && error.code === HostErrors.NOT_FOUND.code) return null;
      throw error;
    }
  }
}
