import {
  type ActionEmailParams,
  EmailService,
  type EmailVerificationEmailParams,
  type InvitationEmailParams,
  type PasswordResetEmailParams,
  type WelcomeEmailParams,
} from './email.service';
import type { EmailMessage } from './email-message';

/**
 * What every provider shares: each send of the {@link EmailService} port is one
 * {@link EmailMessage}, and a driver only says how a message is delivered.
 */
export abstract class EmailDriver extends EmailService {
  protected abstract deliver(to: string, message: EmailMessage): Promise<void>;

  sendPasswordReset(to: string, params: PasswordResetEmailParams): Promise<void> {
    return this.deliver(to, { kind: 'password-reset', params });
  }

  sendEmailVerification(to: string, params: EmailVerificationEmailParams): Promise<void> {
    return this.deliver(to, { kind: 'email-verification', params });
  }

  sendWelcome(to: string, params: WelcomeEmailParams): Promise<void> {
    return this.deliver(to, { kind: 'welcome', params });
  }

  sendInvitation(to: string, params: InvitationEmailParams): Promise<void> {
    return this.deliver(to, { kind: 'invitation', params });
  }

  sendAction(to: string, params: ActionEmailParams): Promise<void> {
    return this.deliver(to, { kind: 'action', params });
  }
}
