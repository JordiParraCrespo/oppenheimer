import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';

export class DeleteArtifactCommand extends CommandBase {
  /** The request's workspace; null when it acts in none. */
  readonly organizationId: string | null;
  readonly artifactId: string;

  constructor(props: CommandProps<DeleteArtifactCommand>) {
    super(props);
    this.organizationId = props.organizationId;
    this.artifactId = props.artifactId;
  }
}
