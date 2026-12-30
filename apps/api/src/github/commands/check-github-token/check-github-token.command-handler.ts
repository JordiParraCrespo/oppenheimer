import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import { GithubTokenResolver } from '../../application/credentials/github-token.resolver';
import { CheckGithubTokenCommand } from './check-github-token.command';

@CommandHandler(CheckGithubTokenCommand)
export class CheckGithubTokenCommandHandler
  implements ICommandHandler<CheckGithubTokenCommand, string>
{
  constructor(
    private readonly tokens: GithubTokenResolver,
    private readonly clock: Clock,
  ) {}

  async execute(command: CheckGithubTokenCommand): Promise<string> {
    await this.tokens.recheck(command.userId, command.tokenId, this.clock.now().toDate());
    return command.tokenId;
  }
}
