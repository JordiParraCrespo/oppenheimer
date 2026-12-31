import { Injectable, Logger } from '@nestjs/common';
import { EmailDriver } from './email-driver';
import type { EmailMessage } from './email-message';

@Injectable()
export class ConsoleEmailService extends EmailDriver {
  private readonly logger = new Logger(ConsoleEmailService.name);

  protected async deliver(to: string, { kind, params }: EmailMessage): Promise<void> {
    const parts = [`[${kind.replace('-', ' ').toUpperCase()}] To: ${to}`];
    // The other kinds are named by their tag; an action is whatever its subject says.
    if (kind === 'action') parts.push(`Subject: ${params.subject}`);
    parts.push(`Locale: ${params.locale}`);
    if ('url' in params) parts.push(`URL: ${params.url}`);
    // allow(log-shape): this driver delivers to the terminal, where a developer and the e2e suite read the mail
    this.logger.log(parts.join(' | '));
  }
}
