/** Where a message or its thread opens in Gmail, in the account it belongs to. */
export function gmailMessageLink(accountEmail: string, messageId: string): string {
  return `https://mail.google.com/mail/?authuser=${encodeURIComponent(accountEmail)}#all/${encodeURIComponent(messageId)}`;
}
