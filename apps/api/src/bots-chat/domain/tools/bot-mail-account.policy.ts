import type { GmailConnectionEntity } from '../../../mail/domain/gmail-connection.entity';
import { promptText } from './bot-prompt-text.policy';

export const NO_GMAIL = promptText('mail/tools.no-gmail');

/** One account, as `list_gmail_accounts` and every answer's header name it. */
export function describeAccount(connection: GmailConnectionEntity): string {
  const state = connection.isActive ? 'connected' : promptText('mail/tools.describe-account');
  return `"${connection.label}" <${connection.accountEmail}> (account id ${connection.id}, ${state})`;
}
