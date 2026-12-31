import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { ArtifactFormat, BotId, OrganizationId } from '@oppenheimer/shared';

/** What a publish answers: the artifact, whether it revised one the bot had, and whether that closed its public link. */
export interface PublishedArtifact {
  artifactId: string;
  revised: boolean;
  unshared: boolean;
}

/**
 * A bot publishes a page to its workspace's Artifacts, or, with
 * `artifactId`, revises one it published. Bots alone send it: no route does.
 */
export class PublishArtifactCommand extends CommandBase {
  readonly organizationId: OrganizationId;
  readonly botId: BotId;
  /** One of this bot's artifacts to revise; null for a new one. */
  readonly artifactId: string | null;
  readonly title: string;
  readonly format: ArtifactFormat;
  readonly content: string;

  constructor(props: CommandProps<PublishArtifactCommand>) {
    super(props);
    this.organizationId = props.organizationId;
    this.botId = props.botId;
    this.artifactId = props.artifactId;
    this.title = props.title;
    this.format = props.format;
    this.content = props.content;
  }
}
