import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { PullRequestReadPort } from '../../../github/application/pull-requests/pull-request-read.port';
import { PULL_REQUEST_READS } from '../../../github/github.di-tokens';
import {
  PullRequestCheckNotFailingError,
  PullRequestChecksUnreadableError,
  PullRequestNoActiveOrganizationError,
} from '../../application/pull-request-errors.factory';
import type { CiFindingRepositoryPort } from '../../database/ci-finding.repository.port';
import { CiFindingEntity } from '../../domain/ci-finding.entity';
import { CI_FINDING_REPOSITORY } from '../../pull-requests.di-tokens';
import { RecordCiFindingsCommand } from './record-ci-findings.command';

/**
 * Files what failing checks on a pull request came to. The pull request is read as the
 * caller, so a finding is filed only on one they can read, against the head
 * GitHub shows now, and only for a check failing on it: a finding about a
 * check that passed, or on a commit since pushed over, is not one. Answers the
 * head commit the findings were filed on.
 */
@CommandHandler(RecordCiFindingsCommand)
export class RecordCiFindingsCommandHandler
  implements ICommandHandler<RecordCiFindingsCommand, string>
{
  constructor(
    @Inject(PULL_REQUEST_READS) private readonly reads: PullRequestReadPort,
    @Inject(CI_FINDING_REPOSITORY) private readonly findings: CiFindingRepositoryPort,
  ) {}

  async execute(command: RecordCiFindingsCommand): Promise<string> {
    const { scope, address } = command;
    const { organizationId } = scope;
    if (!organizationId) throw new PullRequestNoActiveOrganizationError();
    const snapshot = await this.reads.pullRequest(scope, address);
    if (!snapshot.checks.value) {
      throw new PullRequestChecksUnreadableError({
        detail: `GitHub refused: ${snapshot.checks.refusal}`,
      });
    }
    const failing = (snapshot.checks.value.failing ?? []).map((check) => check.name);
    // The tool's schema trimmed every field: the name compared is the name stored.
    const strangers = command.findings.filter((finding) => !failing.includes(finding.check));
    if (strangers.length > 0) {
      throw new PullRequestCheckNotFailingError({
        detail: `Not failing on ${snapshot.pull.headSha.slice(0, 7)}: ${strangers.map((finding) => finding.check).join(', ')}. Failing: ${failing.join(', ') || 'none'}`,
      });
    }
    await this.findings.record(
      command.findings.map((finding) =>
        CiFindingEntity.record({
          ...finding,
          organizationId,
          githubRepoId: address.githubRepoId,
          number: address.number,
          headSha: snapshot.pull.headSha,
          recordedByUserId: scope.userId,
          recordedByBotId: command.botId,
        }),
      ),
    );
    return snapshot.pull.headSha;
  }
}
