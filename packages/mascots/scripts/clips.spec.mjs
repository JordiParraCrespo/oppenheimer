import { describe, expect, it } from 'vitest';
import { clipFault } from './clips.mjs';

// Breaks when a render the console cannot use is uploaded: a browser draws it as
// nothing, or a list of bots loads far more than its faces are worth.
describe('a clip about to be published', () => {
  const mp4 = (boxes, size = 0) => Buffer.from(`\0\0\0\0ftyp${boxes}`.padEnd(size), 'latin1');

  it('is taken when a browser can start it before it has loaded whole', () => {
    expect(clipFault('idle', mp4('moov mdat'))).toBeNull();
  });

  it('is refused in another format, or with its index last', () => {
    expect(clipFault('idle', Buffer.from('GIF89a'))).not.toBeNull();
    expect(clipFault('idle', mp4('mdat moov'))).not.toBeNull();
  });

  it('is refused when too heavy for the console, a face sooner than a whole character', () => {
    expect(clipFault('idle', mp4('moov mdat', 60_000))).toBeNull();
    expect(clipFault('idle-face', mp4('moov mdat', 60_000))).not.toBeNull();
    expect(clipFault('idle', mp4('moov mdat', 200_000))).not.toBeNull();
  });
});
