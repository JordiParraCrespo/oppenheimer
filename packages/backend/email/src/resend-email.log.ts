/**
 * The structured records the Resend adapter hands its logger, one builder per
 * event. Each takes only the operational fields it names, so the recipient,
 * the subject and the provider's own words (which quote the address they
 * refuse) cannot ride along into the log.
 */

/** Which mail a provider was handed. Bounded, unlike a subject, which can name a workspace or a person. */
export type EmailKind =
  | 'password-reset'
  | 'email-verification'
  | 'welcome'
  | 'invitation'
  | 'action';

export interface ResendSendFailedLog {
  message: 'Resend failed to send an email';
  kind: EmailKind;
  /** Resend's error name (`validation_error`), a closed set of its API. */
  code: string;
  status: number | null;
}

export function resendSendFailedLog(fields: {
  kind: EmailKind;
  code: string;
  status: number | null;
}): ResendSendFailedLog {
  return {
    message: 'Resend failed to send an email',
    kind: fields.kind,
    code: fields.code,
    status: fields.status,
  };
}

export interface ResendSentLog {
  message: 'Resend sent an email';
  kind: EmailKind;
  /** Resend's id for the mail, what its dashboard finds it by. */
  emailId: string | undefined;
}

export function resendSentLog(fields: {
  kind: EmailKind;
  emailId: string | undefined;
}): ResendSentLog {
  return { message: 'Resend sent an email', kind: fields.kind, emailId: fields.emailId };
}
