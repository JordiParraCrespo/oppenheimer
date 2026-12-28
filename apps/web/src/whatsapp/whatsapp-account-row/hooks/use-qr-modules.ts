import { useSubscription } from '@oppenheimer/frontend-core/react';
import { useState } from 'react';
import { encodeQr } from '../lib/qr-encoder';

type Modules = readonly (readonly boolean[])[];

/**
 * A QR code's modules for `text`; null until the encoder, loaded on first use
 * (`encodeQr`), has answered for this text. A code replaced while it was being
 * encoded is dropped, so it never takes the place of the newer one.
 */
export function useQrModules(text: string | null): Modules | null {
  const [encoded, setEncoded] = useState<{ text: string; modules: Modules } | null>(null);
  useSubscription(text || null, () => {
    if (!text) return;
    let live = true;
    void encodeQr(text).then((modules) => {
      if (live) setEncoded({ text, modules });
    });
    return () => {
      live = false;
    };
  });
  return encoded && encoded.text === text ? encoded.modules : null;
}
