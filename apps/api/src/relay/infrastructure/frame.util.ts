import { LINK_FRAME_HEADER_BYTES } from '@oppenheimer/shared/protocol';

/**
 * The runner link's binary frame: a 4-byte big-endian attachment id, then the
 * PTY bytes. The width is
 * the protocol's, shared with the runner.
 */
export const FRAME_HEADER_BYTES = LINK_FRAME_HEADER_BYTES;

export const MAX_ATTACHMENT_ID = 0xffffffff;

export function encodeFrame(attachmentId: number, bytes: Uint8Array): Buffer {
  if (!Number.isInteger(attachmentId) || attachmentId < 0 || attachmentId > MAX_ATTACHMENT_ID) {
    // allow(plain-error): every id comes from `LinkAttachments`, which wraps before the ceiling
    throw new RangeError(`attachment id out of range: ${attachmentId}`);
  }
  const frame = Buffer.allocUnsafe(FRAME_HEADER_BYTES + bytes.byteLength);
  frame.writeUInt32BE(attachmentId, 0);
  frame.set(bytes, FRAME_HEADER_BYTES);
  return frame;
}

export interface DecodedFrame {
  attachmentId: number;
  bytes: Buffer;
}

/** `null` for a frame too short to carry a header: dropped, never guessed at. */
export function decodeFrame(frame: Buffer): DecodedFrame | null {
  if (frame.byteLength < FRAME_HEADER_BYTES) return null;
  return {
    attachmentId: frame.readUInt32BE(0),
    bytes: frame.subarray(FRAME_HEADER_BYTES),
  };
}
