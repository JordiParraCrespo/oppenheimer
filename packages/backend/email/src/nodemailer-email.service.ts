import { Injectable } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { EmailDriver } from './email-driver';
import type { EmailMessage } from './email-message';
import { renderEmail } from './render';

@Injectable()
export class NodemailerEmailService extends EmailDriver {
  private readonly transporter: nodemailer.Transporter;
  private readonly from: string;

  constructor(configService: ConfigService) {
    super();
    this.from = configService.getOrThrow<string>('email.from');
    const port = configService.get<number>('email.smtpPort');
    const user = configService.get<string>('email.smtpUser');
    const pass = configService.get<string>('email.smtpPass');
    this.transporter = nodemailer.createTransport({
      host: configService.get('email.smtpHost'),
      port,
      // 465 speaks TLS from the first byte; other ports upgrade with STARTTLS
      // when the server offers it.
      secure: port === 465,
      // A relay that trusts the sender's network takes no credentials, and
      // blank ones would make nodemailer try to log in anyway.
      ...(user && pass ? { auth: { user, pass } } : {}),
    });
  }

  protected async deliver(to: string, message: EmailMessage): Promise<void> {
    await this.transporter.sendMail({
      from: this.from,
      to,
      subject: message.params.subject,
      html: await renderEmail(message),
    });
  }
}
