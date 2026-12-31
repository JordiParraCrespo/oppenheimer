import { connect } from 'node:net';

const LONGEST_WAIT_MS = 1000;

/** Whether something answers on `port` of this machine. */
export function isListening(port, host = '127.0.0.1') {
  return new Promise((done) => {
    const socket = connect({ port, host, timeout: LONGEST_WAIT_MS });
    const end = (isUp) => {
      socket.destroy();
      done(isUp);
    };
    socket.once('connect', () => end(true));
    socket.once('timeout', () => end(false));
    socket.once('error', () => end(false));
  });
}
