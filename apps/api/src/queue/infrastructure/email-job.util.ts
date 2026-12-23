import type { EmailService } from '@oppenheimer/backend-email';
import type { LocalizedFormatter } from '@oppenheimer/backend-i18n';
import type { z } from 'zod';
import type { EmailJobMapper } from '../email-job.mapper';
import {
  type EmailRecipient,
  hostNetworkChangedEmailJobSchema,
  hostPairedEmailJobSchema,
  invitationEmailJobSchema,
  linkEmailJobSchema,
  welcomeEmailJobSchema,
} from './email-job.types';

/** What a job's email is written with and sent through. */
interface EmailJobTools {
  emails: EmailService;
  mapper: EmailJobMapper;
}

/** A queued job whose payload was read: who it is for, and how to send it. */
export interface ReadableEmailJob {
  recipient: EmailRecipient;
  send(tools: EmailJobTools, t: LocalizedFormatter): Promise<void>;
}

/**
 * A job that cannot become an email: no email has its name, or its payload
 * lacks what the email needs. The message is kept as the job's failed reason
 * and goes to the log and the error tracker, so it names fields and never
 * quotes a value: a payload holds an address and a tokenized link.
 */
export class EmailJobRefusedError extends Error {
  override readonly name = 'EmailJobRefusedError';

  constructor(readonly reason: string) {
    super(`Email job refused: ${reason}`);
  }
}

/** One row of {@link EMAIL_JOBS}: the sender is typed by what its schema reads. */
function emailJob<Schema extends z.ZodType<EmailRecipient>>(
  schema: Schema,
  send: (data: z.output<Schema>, tools: EmailJobTools, t: LocalizedFormatter) => Promise<void>,
) {
  return (input: unknown): ReadableEmailJob => {
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      const fields = parsed.error.issues.map((issue) => issue.path.join('.') || 'payload');
      throw new EmailJobRefusedError(`invalid ${fields.join(', ')}`);
    }
    return { recipient: parsed.data, send: (tools, t) => send(parsed.data, tools, t) };
  };
}

/** Every email the queue can send, by job name. A name that is not here is refused. */
const EMAIL_JOBS = {
  'password-reset': emailJob(linkEmailJobSchema, (data, { emails, mapper }, t) =>
    emails.sendPasswordReset(data.to, mapper.toPasswordReset(data, t)),
  ),
  'email-verification': emailJob(linkEmailJobSchema, (data, { emails, mapper }, t) =>
    emails.sendEmailVerification(data.to, mapper.toEmailVerification(data, t)),
  ),
  welcome: emailJob(welcomeEmailJobSchema, (data, { emails, mapper }, t) =>
    emails.sendWelcome(data.to, mapper.toWelcome(data, t)),
  ),
  invitation: emailJob(invitationEmailJobSchema, (data, { emails, mapper }, t) =>
    emails.sendInvitation(data.to, mapper.toInvitation(data, t)),
  ),
  'host-paired': emailJob(hostPairedEmailJobSchema, (data, { emails, mapper }, t) =>
    emails.sendAction(data.to, mapper.toHostPaired(data, t)),
  ),
  'host-network-changed': emailJob(
    hostNetworkChangedEmailJobSchema,
    (data, { emails, mapper }, t) =>
      emails.sendAction(data.to, mapper.toHostNetworkChanged(data, t)),
  ),
};

/** Own names only: `constructor` is on every object and is no email. */
function isEmailJobName(name: string): name is keyof typeof EMAIL_JOBS {
  return Object.hasOwn(EMAIL_JOBS, name);
}

/** Reads a queued job, or throws {@link EmailJobRefusedError}. */
export function readEmailJob(name: string, input: unknown): ReadableEmailJob {
  if (!isEmailJobName(name)) throw new EmailJobRefusedError('unknown job name');
  return EMAIL_JOBS[name](input);
}
