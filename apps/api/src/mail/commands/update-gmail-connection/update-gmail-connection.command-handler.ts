import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { MailGmailNotConnectedError } from '../../application/mail-errors.factory';
import type { GmailConnectionRepositoryPort } from '../../database/gmail-connection.repository.port';
import { GMAIL_CONNECTION_REPOSITORY } from '../../mail.di-tokens';
import { UpdateGmailConnectionCommand } from './update-gmail-connection.command';

/** Renames one of the caller's Gmail accounts; a blank name falls back to its address. */
@CommandHandler(UpdateGmailConnectionCommand)
export class UpdateGmailConnectionCommandHandler
  implements ICommandHandler<UpdateGmailConnectionCommand, AggregateID>
{
  constructor(
    @Inject(GMAIL_CONNECTION_REPOSITORY)
    private readonly connections: GmailConnectionRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute({
    scope,
    connectionId,
    input,
  }: UpdateGmailConnectionCommand): Promise<AggregateID> {
    const found = await this.connections.findOwnById(scope, connectionId);
    const connection = requireFound(found, MailGmailNotConnectedError);
    connection.rename(input.label, this.clock.now().toDate());
    await this.connections.saveLabel(connection);
    return connection.id;
  }
}
