import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import { GithubTokenResolver } from '../../application/credentials/github-token.resolver';
import { AddGithubTokenCommand } from './add-github-token.command';

@CommandHandler(AddGithubTokenCommand)
export class AddGithubTokenCommandHandler
  implements ICommandHandler<AddGithubTokenCommand, string>
{
  constructor(
    private readonly tokens: GithubTokenResolver,
    private readonly clock: Clock,
  ) {}

  async execute(command: AddGithubTokenCommand): Promise<string> {
    return this.tokens.add(command.userId, command.label, command.token, this.clock.now().toDate());
  }
}
