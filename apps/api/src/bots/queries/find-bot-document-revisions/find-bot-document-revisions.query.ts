import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { BotDocumentName } from '@oppenheimer/shared';
import type { BotDocumentRevisionPage } from '../../database/bot-document.repository.port';

/** The page, and the document it was read from: the one its cursor is issued for. */
export interface FindBotDocumentRevisionsResult {
  name: BotDocumentName;
  page: BotDocumentRevisionPage;
}

export class FindBotDocumentRevisionsQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly botId: string;
  readonly name: string;
  readonly limit: number;
  /** The previous page's `meta.nextCursor`, as the client sent it. */
  readonly cursor: string | undefined;

  constructor(props: {
    scope: AccessScope;
    botId: string;
    name: string;
    limit: number;
    cursor?: string;
  }) {
    super();
    this.scope = props.scope;
    this.botId = props.botId;
    this.name = props.name;
    this.limit = props.limit;
    this.cursor = props.cursor;
  }
}
