import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireOrganization } from '@oppenheimer/backend-authz';
import { Clock, requireFound } from '@oppenheimer/backend-core';
import {
  InboxReportAlreadyAnsweredError,
  InboxReportNotFoundError,
} from '../../application/inbox-errors.factory';
import type { InboxReportRepositoryPort } from '../../database/inbox-report.repository.port';
import { INBOX_REPORT_REPOSITORY } from '../../inbox.di-tokens';
import { AnswerInboxReportCommand } from './answer-inbox-report.command';

/**
 * The person answers a report in their Inbox, once. A report already
 * answered keeps its answer, whether that is seen on the read or lost to
 * another answer landing first.
 */
@CommandHandler(AnswerInboxReportCommand)
export class AnswerInboxReportCommandHandler
  implements ICommandHandler<AnswerInboxReportCommand, string>
{
  constructor(
    @Inject(INBOX_REPORT_REPOSITORY) private readonly reports: InboxReportRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: AnswerInboxReportCommand): Promise<string> {
    const { organizationId, userId, reportId, text } = command;
    requireOrganization(organizationId);
    const report = requireFound(
      await this.reports.findOne(organizationId, reportId),
      InboxReportNotFoundError,
      { detail: `No report ${reportId}` },
    );
    const alreadyAnswered = new InboxReportAlreadyAnsweredError({
      detail: `Report ${reportId} has its answer`,
    });
    if (report.status === 'answered') throw alreadyAnswered;
    report.answerWith(text, userId, this.clock.now().toDate());
    if (!(await this.reports.saveAnswer(report))) throw alreadyAnswered;
    return report.id;
  }
}
