import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import {
  LINK_MAX_BUFFERED_BYTES,
  SocketRunnerLink,
} from '../infrastructure/socket-runner-link.adapter';
import { openSocketFake } from './relay-sockets.spec-support';

/**
 * A runner that stopped reading is closed, never skipped: a frame dropped
 * silently could be a credit, and a lost credit stalls its pane for good.
 */
describe('SocketRunnerLink', () => {
  it('closes a runner past the buffer bound instead of dropping the frame', () => {
    const socket = openSocketFake({ bufferedAmount: LINK_MAX_BUFFERED_BYTES });
    const link = new SocketRunnerLink(testId('host'), 'run', 1, socket, new Date());
    expect(link.send({ type: 'attachment.credit', attachmentId: 3, bytes: 10 })).toBe(false);
    expect(socket.send).not.toHaveBeenCalled();
    expect(socket.close).toHaveBeenCalledWith(1013, 'slow consumer');
  });
});
