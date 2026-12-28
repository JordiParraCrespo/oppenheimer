/** What a bot's tab asks of the reader: waiting on them first, then a reply not read; none otherwise. */
export function tabAttention(bot: { needsInput: boolean; unread: boolean }) {
  if (bot.needsInput) return 'needs-you';
  if (bot.unread) return 'unread';
  return undefined;
}
