import { render } from '@react-email/render';
import * as React from 'react';
import type { EmailMessage } from './email-message';
import { ActionEmail } from './templates/action-email';
import { EmailVerificationEmail } from './templates/email-verification';
import { InvitationEmail } from './templates/invitation';
import { PasswordResetEmail } from './templates/password-reset';
import { WelcomeEmail } from './templates/welcome';

/** The HTML of a message, the same whichever provider delivers it. */
export function renderEmail(message: EmailMessage): Promise<string> {
  return render(templateOf(message));
}

function templateOf(message: EmailMessage): React.ReactElement {
  switch (message.kind) {
    case 'password-reset':
      return React.createElement(PasswordResetEmail, message.params);
    case 'email-verification':
      return React.createElement(EmailVerificationEmail, message.params);
    case 'welcome':
      return React.createElement(WelcomeEmail, message.params);
    case 'invitation':
      return React.createElement(InvitationEmail, message.params);
    case 'action':
      return React.createElement(ActionEmail, message.params);
  }
}
