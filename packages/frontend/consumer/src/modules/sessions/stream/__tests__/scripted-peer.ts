const unplanned = (method: string) => (): never => {
  throw new Error(`The spec did not plan a call to ${method}`);
};

/** A data channel whose far end is the spec: it keeps what was sent. */
export class ScriptedChannel extends EventTarget implements RTCDataChannel {
  readonly sent: (string | Uint8Array)[] = [];
  binaryType: BinaryType = 'blob';
  readonly bufferedAmount = 0;
  bufferedAmountLowThreshold = 0;
  readonly id = null;
  readonly maxPacketLifeTime = null;
  readonly maxRetransmits = null;
  readonly negotiated = false;
  readonly ordered: boolean;
  readonly protocol = '';
  readyState: RTCDataChannelState = 'connecting';
  onbufferedamountlow: RTCDataChannel['onbufferedamountlow'] = null;
  onclosing: RTCDataChannel['onclosing'] = null;
  onerror: RTCDataChannel['onerror'] = null;
  onopen: RTCDataChannel['onopen'] = null;
  onmessage: RTCDataChannel['onmessage'] = null;
  onclose: RTCDataChannel['onclose'] = null;

  constructor(
    readonly label: string,
    readonly init: RTCDataChannelInit | undefined,
  ) {
    super();
    this.ordered = init?.ordered ?? true;
  }

  send(data: string | Blob | ArrayBuffer | ArrayBufferView) {
    if (typeof data === 'string') this.sent.push(data);
    else if (ArrayBuffer.isView(data)) {
      this.sent.push(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    } else throw new Error('The spec did not plan a frame that is neither text nor a byte view');
  }

  close() {
    this.readyState = 'closed';
    this.onclose?.(new Event('close'));
  }

  /** The far end takes the channel. */
  open() {
    this.readyState = 'open';
    this.onopen?.(new Event('open'));
  }

  /** The far end sends a handshake message. */
  text(message: unknown) {
    this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(message) }));
  }

  /** The far end sends output. */
  bytes(text: string) {
    this.onmessage?.(new MessageEvent('message', { data: new TextEncoder().encode(text).buffer }));
  }

  /** The handshake messages the browser sent. */
  handshake(): { t: string; [key: string]: unknown }[] {
    return this.sent
      .filter((item): item is string => typeof item === 'string')
      .map((item) => JSON.parse(item));
  }

  /** The keystrokes the browser sent, as text. */
  typed(): string {
    return this.sent
      .filter((item): item is Uint8Array => typeof item !== 'string')
      .map((item) => new TextDecoder().decode(item))
      .join('');
  }
}

/**
 * A peer connection the spec answers for: it offers `offer`, gathers at once,
 * and keeps the channel, the answer and whether it was closed. Whatever else a
 * peer connection does, the direct path does not use, and a call to it throws.
 */
export class ScriptedPeer extends EventTarget implements RTCPeerConnection {
  channel: ScriptedChannel | null = null;
  remote: RTCSessionDescriptionInit | null = null;
  closed = false;

  localDescription: RTCSessionDescription | null = null;
  readonly remoteDescription = null;
  readonly currentLocalDescription = null;
  readonly currentRemoteDescription = null;
  readonly pendingLocalDescription = null;
  readonly pendingRemoteDescription = null;
  readonly canTrickleIceCandidates = null;
  readonly connectionState: RTCPeerConnectionState = 'new';
  readonly iceConnectionState: RTCIceConnectionState = 'new';
  readonly iceGatheringState: RTCIceGatheringState = 'complete';
  readonly signalingState: RTCSignalingState = 'stable';
  readonly sctp = null;
  onconnectionstatechange: RTCPeerConnection['onconnectionstatechange'] = null;
  ondatachannel: RTCPeerConnection['ondatachannel'] = null;
  onicecandidate: RTCPeerConnection['onicecandidate'] = null;
  onicecandidateerror: RTCPeerConnection['onicecandidateerror'] = null;
  oniceconnectionstatechange: RTCPeerConnection['oniceconnectionstatechange'] = null;
  onicegatheringstatechange: RTCPeerConnection['onicegatheringstatechange'] = null;
  onnegotiationneeded: RTCPeerConnection['onnegotiationneeded'] = null;
  onsignalingstatechange: RTCPeerConnection['onsignalingstatechange'] = null;
  ontrack: RTCPeerConnection['ontrack'] = null;

  constructor(
    readonly config: RTCConfiguration,
    private readonly offer: string,
  ) {
    super();
  }

  createDataChannel(label: string, init?: RTCDataChannelInit) {
    this.channel = new ScriptedChannel(label, init);
    return this.channel;
  }

  createOffer(options?: RTCOfferOptions): Promise<RTCSessionDescriptionInit>;
  createOffer(
    resolve: RTCSessionDescriptionCallback,
    reject: RTCPeerConnectionErrorCallback,
  ): Promise<void>;
  createOffer(first?: RTCOfferOptions | RTCSessionDescriptionCallback): Promise<unknown> {
    if (typeof first === 'function') return unplanned('createOffer with callbacks')();
    return Promise.resolve({ type: 'offer' as const, sdp: this.offer });
  }

  async setLocalDescription(description?: RTCLocalSessionDescriptionInit) {
    const { type = 'offer', sdp = '' } = description ?? {};
    this.localDescription = { type, sdp, toJSON: () => ({ type, sdp }) };
  }

  async setRemoteDescription(description: RTCSessionDescriptionInit) {
    this.remote = description;
  }

  close() {
    this.closed = true;
  }

  addIceCandidate = unplanned('addIceCandidate');
  addTrack = unplanned('addTrack');
  addTransceiver = unplanned('addTransceiver');
  createAnswer = unplanned('createAnswer');
  getConfiguration = unplanned('getConfiguration');
  getReceivers = unplanned('getReceivers');
  getSenders = unplanned('getSenders');
  getStats = unplanned('getStats');
  getTransceivers = unplanned('getTransceivers');
  removeTrack = unplanned('removeTrack');
  restartIce = unplanned('restartIce');
  setConfiguration = unplanned('setConfiguration');
}
