import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId } from '@oppenheimer/shared';

/**
 * Close an artifact's public link. The person closes any page's; a bot
 * (`botId`) only one it published.
 */
export class UnshareArtifactCommand extends CommandBase {
  /** The request's workspace; null when it acts in none. */
  readonly organizationId: OrganizationId | null;
  readonly artifactId: string;
  /** The bot that asks, held to its own pages; null for the person. */
  readonly botId: BotId | null;

  constructor(props: CommandProps<UnshareArtifactCommand>) {
    super(props);
    this.organizationId = props.organizationId;
    this.artifactId = props.artifactId;
    this.botId = props.botId;
  }
}
