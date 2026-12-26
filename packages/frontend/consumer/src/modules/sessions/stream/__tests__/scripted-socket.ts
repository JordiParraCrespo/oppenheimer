/**
 * A browser `WebSocket` whose far end is the spec: it keeps what was sent and
 * says what the spec tells it to. It dials nothing.
 */
export class ScriptedSocket extends EventTarget implements WebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;

  readonly sent: (string | Uint8Array)[] = [];
  readyState: WebSocket['readyState'] = 0;
  binaryType: BinaryType = 'blob';
  readonly bufferedAmount = 0;
  readonly extensions = '';
  readonly protocol = '';
  onopen: WebSocket['onopen'] = null;
  onmessage: WebSocket['onmessage'] = null;
  onclose: WebSocket['onclose'] = null;
  onerror: WebSocket['onerror'] = null;
  /** What the code under test closed it with, once it did. */
  closedWith: { code?: number; reason?: string } | null = null;

  constructor(
    readonly url: string,
    readonly protocols: string[],
  ) {
    super();
  }

  send(data: string | BufferSource | Blob) {
    if (typeof data === 'string') this.sent.push(data);
    else if (ArrayBuffer.isView(data)) {
      this.sent.push(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    } else throw new Error('The spec did not plan a frame that is neither text nor a byte view');
  }

  close(code?: number, reason?: string) {
    this.closedWith = { code, reason };
    this.readyState = 3;
  }

  /** The far end takes the connection. */
  open() {
    this.readyState = 1;
    this.onopen?.(new Event('open'));
  }

  /** The far end sends a control message. */
  text(message: unknown) {
    this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(message) }));
  }

  /** The far end sends output. */
  bytes(text: string) {
    this.onmessage?.(new MessageEvent('message', { data: new TextEncoder().encode(text).buffer }));
  }

  /** The connection ends from the far side. */
  drop(code: number) {
    this.readyState = 3;
    this.onclose?.(new CloseEvent('close', { code, wasClean: false }));
  }

  /** The control messages sent, parsed. */
  controls(): { type: string; [key: string]: unknown }[] {
    return this.sent
      .filter((item): item is string => typeof item === 'string')
      .map((item) => JSON.parse(item));
  }

  /** The keystrokes sent, as text. */
  typed(): string {
    return this.sent
      .filter((item): item is Uint8Array => typeof item !== 'string')
      .map((item) => new TextDecoder().decode(item))
      .join('');
  }
}
