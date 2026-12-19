import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';

/** Reads one watched repository's open pull requests from GitHub again, for one workspace. */
export class ReconcilePullRequestsCommand extends CommandBase {
  readonly organizationId: string;
  readonly githubRepoId: number;

  constructor(props: CommandProps<ReconcilePullRequestsCommand>) {
    super(props);
    this.organizationId = props.organizationId;
    this.githubRepoId = props.githubRepoId;
  }
}
