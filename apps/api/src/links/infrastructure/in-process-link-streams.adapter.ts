import { Injectable } from '@nestjs/common';
import type { HostId } from '@oppenheimer/shared';
import type {
  LinkStream,
  LinkStreamFrame,
  LinkStreamsPort,
} from '../application/link-streams.port';

interface OpenStream {
  hostId: HostId;
  frames: LinkStreamFrame[];
  waiting: ((frame: LinkStreamFrame | null) => void) | null;
  closed: boolean;
}

/**
 * Open streams in a map keyed by `commandId`, each a queue its reader drains.
 * A frame from another host's link never lands in one.
 */
@Injectable()
export class InProcessLinkStreams implements LinkStreamsPort {
  private readonly streams = new Map<string, OpenStream>();

  open(hostId: HostId, commandId: string): LinkStream {
    const stream: OpenStream = { hostId, frames: [], waiting: null, closed: false };
    this.streams.set(commandId, stream);
    return {
      next: () => {
        const frame = stream.frames.shift();
        if (frame) return Promise.resolve(frame);
        if (stream.closed) return Promise.resolve(null);
        return new Promise((resolve) => {
          stream.waiting = resolve;
        });
      },
      close: () => {
        if (stream.closed) return;
        stream.closed = true;
        if (this.streams.get(commandId) === stream) this.streams.delete(commandId);
        const waiting = stream.waiting;
        stream.waiting = null;
        waiting?.(null);
      },
    };
  }

  deliver(hostId: HostId, frame: LinkStreamFrame): boolean {
    const stream = this.streams.get(frame.commandId);
    if (!stream || stream.hostId !== hostId || stream.closed) return false;
    const waiting = stream.waiting;
    if (waiting) {
      stream.waiting = null;
      waiting(frame);
    } else {
      stream.frames.push(frame);
    }
    return true;
  }
}
