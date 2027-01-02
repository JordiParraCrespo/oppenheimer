import { z } from 'zod';

/** A SHA-256 digest, or 32 random bytes, in base64url. */
const base64Url256 = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/**
 * What the desktop app sends the browser with: the digest of a secret it keeps
 * (PKCE's `S256`), so the code it gets back is worth nothing without the app.
 */
export const desktopChallengeSchema = base64Url256;

/** `POST /api/auth/desktop-sign-in/code`, from the browser the person signed in on. */
export const createDesktopCodeSchema = z.object({ challenge: desktopChallengeSchema });
export type CreateDesktopCodeDto = z.infer<typeof createDesktopCodeSchema>;

/** `POST /api/auth/desktop-sign-in/exchange`, from the app that sent them there. */
export const exchangeDesktopCodeSchema = z.object({
  code: base64Url256,
  verifier: base64Url256,
});
export type ExchangeDesktopCodeDto = z.infer<typeof exchangeDesktopCodeSchema>;
