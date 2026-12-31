import { Injectable } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import type { AccessScope } from '@oppenheimer/backend-authz';
import type { GmailConnectionEntity } from '../../../mail/domain/gmail-connection.entity';
import type { GmailConnectionView } from '../../../mail/queries/find-gmail-connection/find-gmail-connection.query';
import { FindGmailConnectionsQuery } from '../../../mail/queries/find-gmail-connections/find-gmail-connections.query';
import { describeAccount, NO_GMAIL } from '../../domain/tools/bot-mail-account.policy';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';
import type { BotMailAccountsPort } from './bot-mail-accounts.port';
import { BotToolRefusal } from './bot-tool.factory';

/**
 * Which of the owner's Gmail accounts a mail tool's call means: by its id,
 * its address or its name, the way the model was shown them. A name that
 * matches none is refused with the accounts listed, so the bot can correct
 * itself.
 */
@Injectable()
export class BotMailAccountsResolver implements BotMailAccountsPort {
  constructor(private readonly queryBus: QueryBus) {}

  async all(owner: AccessScope): Promise<GmailConnectionEntity[]> {
    const held = await this.queryBus.execute<FindGmailConnectionsQuery, GmailConnectionView[]>(
      new FindGmailConnectionsQuery({ scope: owner }),
    );
    return held.map(({ connection }) => connection);
  }

  async choose(owner: AccessScope, wanted: string | undefined): Promise<GmailConnectionEntity[]> {
    if (wanted) return [await this.one(owner, wanted)];
    const connections = await this.all(owner);
    if (connections.length === 0) throw new BotToolRefusal(NO_GMAIL);
    const active = connections.filter((connection) => connection.isActive);
    if (active.length === 0) {
      throw new BotToolRefusal(
        promptText('mail/tools.choose', {
          connections: connections.map(describeAccount).join('; '),
        }),
      );
    }
    return active;
  }

  async one(owner: AccessScope, wanted: string): Promise<GmailConnectionEntity> {
    const connections = await this.all(owner);
    if (connections.length === 0) throw new BotToolRefusal(NO_GMAIL);
    const needle = wanted.trim().toLowerCase();
    const found =
      connections.find((connection) => connection.id === wanted.trim()) ??
      connections.find((connection) => connection.accountEmail.toLowerCase() === needle) ??
      connections.find((connection) => connection.label.toLowerCase() === needle);
    if (!found) {
      throw new BotToolRefusal(
        promptText('mail/tools.one', {
          wanted,
          connections: connections.map(describeAccount).join('; '),
        }),
      );
    }
    return found;
  }
}
