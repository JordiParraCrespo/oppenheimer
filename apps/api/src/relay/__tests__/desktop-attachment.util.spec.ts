import { EventEmitter } from 'node:events';
import { Logger } from '@nestjs/common';
import type { WebSocket } from 'ws';
import { testId } from '../../__tests__/ids.spec-support';
import { runnerLinkFake } from '../../links/__tests__/runner-link.spec-support';
import type { AttachmentSink } from '../../links/application/link-registry.port';
import { DesktopAttachment } from '../infrastructure/desktop-attachment.util';

/** The browser's socket, as far as a refusal reaches it: what was sent, and its closing. */
class BrowserSocket extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  readonly send = vi.fn();
  readonly close = vi.fn();
}

/** What the browser is told when the host refuses its desktop. */
async function toldOf(code: string, detail?: string): Promise<unknown> {
  let sink: AttachmentSink | undefined;
  const link = runnerLinkFake({
    openAttachment: (opened) => {
      sink = opened;
      return 1;
    },
    send: () => true,
    attachment: () => undefined,
  });
  const socket = new BrowserSocket();
  const desktop = new DesktopAttachment(socket as unknown as WebSocket, link, {
    authorize: async () => ({ allowed: true, hostId: testId('host-1') }),
    everyMs: 60_000,
    logger: new Logger('test'),
  });
  desktop.start();
  sink?.refused(code, detail);
  await vi.waitFor(() => expect(socket.close).toHaveBeenCalled());
  return JSON.parse(String(socket.send.mock.calls[0]?.[0]));
}

describe('what a browser is told of a refused desktop', () => {
  // What breaks it: a detail over what the browser's message holds, so the console drops the refusal whole.
  it('cuts the detail to the 500 characters the message carries', async () => {
    expect(await toldOf('DESKTOP_001', 'd'.repeat(501))).toEqual({
      type: 'refused',
      code: 'DESKTOP_001',
      detail: 'd'.repeat(500),
    });
  });

  // What breaks it: the code said twice, the second time as if it explained the first.
  it('carries no detail when the host gave none beyond its code', async () => {
    expect(await toldOf('DESKTOP_001')).toEqual({ type: 'refused', code: 'DESKTOP_001' });
  });
});
