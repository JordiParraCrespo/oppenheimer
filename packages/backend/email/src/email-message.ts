import type {
  ActionEmailParams,
  EmailVerificationEmailParams,
  InvitationEmailParams,
  PasswordResetEmailParams,
  WelcomeEmailParams,
} from './email.service';

/** One email to send, before a template is rendered: which mail it is and its copy. */
export type EmailMessage =
  | { kind: 'password-reset'; params: PasswordResetEmailParams }
  | { kind: 'email-verification'; params: EmailVerificationEmailParams }
  | { kind: 'welcome'; params: WelcomeEmailParams }
  | { kind: 'invitation'; params: InvitationEmailParams }
  | { kind: 'action'; params: ActionEmailParams };

/** Which mail a provider was handed. Bounded, unlike a subject, which can name a workspace or a person. */
export type EmailKind = EmailMessage['kind'];
