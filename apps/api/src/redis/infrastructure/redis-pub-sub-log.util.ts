import { type LogTextSource, loggedStack } from '@oppenheimer/backend-core';

/** Which of a subscription's two callbacks failed. */
export type SubscriberCallback = 'listener' | 'onLost';

export interface SubscriberFailedLog {
  message: 'Live stream subscriber failed';
  callback: SubscriberCallback;
  channels: readonly string[];
}

export function subscriberFailedLog(fields: {
  callback: SubscriberCallback;
  channels: readonly string[];
}): SubscriberFailedLog {
  return {
    message: 'Live stream subscriber failed',
    callback: fields.callback,
    channels: fields.channels,
  };
}

/**
 * The kind of fault and its frames, never its words: a listener that chokes
 * on a payload (a person's chat, a turn's text) may quote it, or throw it.
 * Never throws: a fault that cannot be read would otherwise leave the
 * boundary that caught it.
 */
export function subscriberFailedStack(error: unknown): string {
  try {
    return error instanceof Error
      ? loggedStack(new UnquotedFault(error))
      : `a thrown ${typeof error}, not an Error`;
  } catch {
    return 'unreadable error';
  }
}

/** Stands for a caught error in a log, with its name and frames and none of its message. */
class UnquotedFault extends Error implements LogTextSource {
  constructor(fault: Error) {
    super(fault.message);
    this.name = fault.name;
    this.stack = fault.stack;
  }

  logText(): string {
    return 'message withheld, it may quote the payload';
  }
}
