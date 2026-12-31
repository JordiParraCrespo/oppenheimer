import type { AccessScope } from '@oppenheimer/backend-authz';
import type { BotDocumentName, BotId, OrganizationId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { BotDocumentRevision } from '../domain/bot.types';
import type { BotDocumentEntity } from '../domain/documents/bot-document.entity';

/** One page of a document's revisions, and the number to read below for the next; null on the last page. */
export interface BotDocumentRevisionPage {
  items: BotDocumentRevision[];
  next: number | null;
}

/** `conflict`: the stored revision moved since the document was read; nothing was written. */
export type BotDocumentWriteOutcome = 'saved' | 'conflict';

export interface BotDocumentRepositoryPort {
  /** A bot's documents, soul first. */
  findAll(scope: AccessScope, botId: BotId): Promise<BotDocumentEntity[]>;
  /** A bot's documents, soul first, for a turn the worker runs in the bot's workspace. */
  findAllForTurn(organizationId: OrganizationId, botId: BotId): Promise<BotDocumentEntity[]>;
  findOne(
    scope: AccessScope,
    botId: BotId,
    name: BotDocumentName,
  ): Promise<Option<BotDocumentEntity>>;
  /**
   * The document at its next revision and that revision's row, in one
   * transaction, conditioned on the revision it was read at.
   */
  save(document: BotDocumentEntity): Promise<BotDocumentWriteOutcome>;
  /** Newest first, at most `limit`, below revision `before` when it is given. */
  findRevisions(
    scope: AccessScope,
    botId: BotId,
    name: BotDocumentName,
    limit: number,
    before?: number,
  ): Promise<BotDocumentRevisionPage>;
  findRevision(
    scope: AccessScope,
    botId: BotId,
    name: BotDocumentName,
    revision: number,
  ): Promise<Option<BotDocumentRevision>>;
}

/** What the chat reads of a bot's documents when the worker runs its turn. */
export type BotDocumentReader = Pick<BotDocumentRepositoryPort, 'findAllForTurn'>;
