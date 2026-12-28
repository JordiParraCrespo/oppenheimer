import { randomBytes } from 'node:crypto';

/** 128 bits: the address is all that guards the page, so it must not be guessable. */
const SHARE_SLUG_BYTES = 16;

/** A new address for a public link (`/a/<slug>`, `/s/<slug>`): 22 characters, safe in a URL. */
export function generateShareSlug(): string {
  return randomBytes(SHARE_SLUG_BYTES).toString('base64url');
}
