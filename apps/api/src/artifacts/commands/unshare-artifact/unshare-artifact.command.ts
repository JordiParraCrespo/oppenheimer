import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';

/**
 * Close an artifact's public link. The person closes any page's; a bot
 * (`botId`) only one it published.
 */
export class UnshareArtifactCommand extends CommandBase {
  /** The request's workspace; null when it acts in none. */
  readonly organizationId: string | null;
  readonly artifactId: string;
  /** The bot that asks, held to its own pages; null for the person. */
  readonly botId: string | null;

  constructor(props: CommandProps<UnshareArtifactCommand>) {
    super(props);
    this.organizationId = props.organizationId;
    this.artifactId = props.artifactId;
    this.botId = props.botId;
  }
}
