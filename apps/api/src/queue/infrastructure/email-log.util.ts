/**
 * The structured records the email worker hands its logger, one builder per
 * event. Each names the mail by its job, so the recipient, the subject, a
 * link or the provider's words cannot ride along into the log.
 */

export interface EmailQueueHeldLog {
  message: 'Email provider rate limit: holding the queue';
  jobId: string | undefined;
  jobName: string;
  holdMs: number;
  resetAt: string;
}

/** The one report of a refusal for rate or quota: the provider's adapter only throws it. */
export function emailQueueHeldLog(fields: {
  jobId: string | undefined;
  jobName: string;
  holdMs: number;
  resetAt: Date;
}): EmailQueueHeldLog {
  return {
    message: 'Email provider rate limit: holding the queue',
    jobId: fields.jobId,
    jobName: fields.jobName,
    holdMs: fields.holdMs,
    resetAt: fields.resetAt.toISOString(),
  };
}

export interface UnknownEmailJobLog {
  message: 'Unknown email job';
  jobId: string | undefined;
  jobName: string;
}

export function unknownEmailJobLog(fields: {
  jobId: string | undefined;
  jobName: string;
}): UnknownEmailJobLog {
  return { message: 'Unknown email job', jobId: fields.jobId, jobName: fields.jobName };
}
