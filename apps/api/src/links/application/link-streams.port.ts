import type { HostId } from '@oppenheimer/shared';
import type {
  BotToolCallMessage,
  BotToolListMessage,
  BotTurnEndedMessage,
  BotTurnOutputMessage,
  CommandFailedMessage,
} from '@oppenheimer/shared/protocol';

/**
 * A frame of a command that answers in many: a bot turn's output batches,
 * the host's asks for the turn's tools meanwhile, then its end, or its
 * refusal.
 */
export type LinkStreamFrame =
  | BotTurnOutputMessage
  | BotTurnEndedMessage
  | BotToolListMessage
  | BotToolCallMessage
  | CommandFailedMessage;

/** One open stream: its frames in the order the link delivered them, until `close`. */
export interface LinkStream {
  /** The next frame, or null once the stream was closed and nothing is left. */
  next(): Promise<LinkStreamFrame | null>;
  /** Stops listening: a frame for it after this goes to the gateway's ordinary routing. */
  close(): void;
}

/**
 * The many-frame sibling of `LinkRepliesPort`: a command whose answer is a
 * stream opens it by `commandId` before it is sent, and the gateway hands it
 * each frame naming that command before routing it anywhere else. In process,
 * for the same reason the replies are.
 */
export interface LinkStreamsPort {
  open(hostId: HostId, commandId: string): LinkStream;
  /** Route an inbound frame; true when an open stream took it. */
  deliver(hostId: HostId, frame: LinkStreamFrame): boolean;
}
