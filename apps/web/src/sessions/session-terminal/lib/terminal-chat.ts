import type { SessionChat, SessionStream } from '@oppenheimer/frontend-consumer';
import type { CodingAgentClear } from '@oppenheimer/shared/agents';
import type { PermissionPromptSpec } from '@oppenheimer/shared/sessions';
import type { SessionTerminalOptions } from './terminal-runtime';

/** The chat view a terminal feeds and types for (0.7), and how its agent is typed to. */
export interface TerminalChat {
  chat: SessionChat;
  /** The agent whose screen the chat reads its working line off (`readAgentActivity`); a guest's page has none to name. */
  agent?: string;
  /** How the agent's prompt is emptied before a message, its files or a question held back (`clearOf`). */
  clear?: CodingAgentClear;
  /** Whether the chat types every message to the agent as a paste (`bracketedOf`). */
  bracketed?: boolean;
  /** The key the chat's Stop presses (`stopOf`). */
  stop?: string;
  /** When the chat's Stop presses its key a second time (`stopAgainMsOf`). */
  stopAgainMs?: number;
  /** Within how long a second Stop would quit the agent (`stopQuitsMsOf`). */
  stopQuitsMs?: number;
  /** How the agent's permission dialog reads, for the chat to answer it (`permissionPromptOf`). */
  permission?: PermissionPromptSpec;
}

/**
 * What the chat over the grid hears from the screen: that the agent is up, what the agent's
 * spinner says, whether it rests or asks something, what it suggests sending next, the feedback it drafted,
 * whose keys the chat offers, and the permission dialog it waits on.
 */
export function chatWatchers({
  chat,
  agent,
  permission,
}: TerminalChat): Pick<
  SessionTerminalOptions,
  'onAgentStarted' | 'activity' | 'onSuggestion' | 'onFeedback' | 'permission'
> {
  return {
    onAgentStarted: () => chat.setStarting(false),
    activity: {
      agent,
      onActivity: (activity) => chat.setActivity(activity),
      onAtRest: (atRest, failure) => chat.setAtRest(atRest, failure),
      onAsking: (asking) => chat.setAsking(asking),
      onPicker: (picker) => chat.setPicker(picker),
    },
    onSuggestion: (suggestion) => chat.setSuggestion(suggestion),
    onFeedback: (feedback) => chat.setFeedback(feedback),
    permission: permission
      ? { spec: permission, onPermission: (prompt) => chat.setPermission(prompt) }
      : undefined,
  };
}

/**
 * Feeds the chat the agent's transcript as `stream` brings it and lends it the
 * stream's input, so the chat types into the same PTY the grid does. Answers
 * how to let go.
 */
export function connectChat(
  { chat, clear, bracketed = false, stop, stopAgainMs, stopQuitsMs }: TerminalChat,
  stream: Pick<SessionStream, 'onChat' | 'send' | 'askOlderChat' | 'onChatImage' | 'askChatImage'>,
): () => void {
  const offBatches = stream.onChat?.((batch) => chat.apply(batch));
  const offImages = stream.onChatImage?.((image) => chat.images.take(image));
  const release = chat.connect(
    (data) => stream.send(data),
    stream.askOlderChat ? (before) => stream.askOlderChat?.(before) : undefined,
    {
      clear,
      bracketed,
      stop,
      stopAgainMs,
      stopQuitsMs,
      askImage: stream.askChatImage ? (ref) => stream.askChatImage?.(ref) : undefined,
    },
  );
  return () => {
    offBatches?.();
    offImages?.();
    release();
  };
}
