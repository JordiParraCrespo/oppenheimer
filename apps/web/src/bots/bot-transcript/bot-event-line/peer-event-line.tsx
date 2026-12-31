import { TraceEvent, TraceNote } from '@oppenheimer/design-system-web';
import { BotMessageSquare } from '@oppenheimer/design-system-web/icons';
import type { BotPeerMessageEvent, BotPeerReplyEvent } from '@oppenheimer/shared/schemas/bot';
import { Trans } from 'react-i18next';

function leadKey(event: BotPeerMessageEvent | BotPeerReplyEvent) {
  if (event.kind === 'bot_message') {
    return event.expectsReply ? 'bots.chat.event.peerAsk' : 'bots.chat.event.peerMessage';
  }
  if (event.outcome === 'answered') return 'bots.chat.event.peerAnswered';
  return event.outcome === 'failed'
    ? 'bots.chat.event.peerFailed'
    : 'bots.chat.event.peerCancelled';
}

/**
 * Another bot's message, or its answer to one this bot asked, on a line
 * naming the bot Oppenheimer recorded as the sender, with what it said
 * folded under it. A message is open, for the turn after it answers it. An
 * answer comes back closed ("Oppie replied"): it can run long, and the bot's
 * own reply under it says what it took from it.
 */
export function PeerEventLine({
  event,
  messageId,
  content,
}: {
  event: BotPeerMessageEvent | BotPeerReplyEvent;
  messageId: string;
  content: string;
}) {
  const failed = event.kind === 'bot_reply' && event.outcome === 'failed';
  return (
    <TraceEvent
      data-message-id={messageId}
      icon={<BotMessageSquare />}
      tone={failed ? 'danger' : 'default'}
      title={
        <Trans
          i18nKey={leadKey(event)}
          values={{ name: event.fromBotName }}
          components={{ bot: <strong /> }}
        />
      }
      defaultOpen={event.kind === 'bot_message'}
    >
      <TraceNote>{content}</TraceNote>
    </TraceEvent>
  );
}
