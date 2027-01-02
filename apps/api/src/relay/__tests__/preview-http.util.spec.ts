import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { previewCookieKey, verifyPreviewCookie } from '../infrastructure/preview-http.util';

const KEY = previewCookieKey('a-secret-of-the-deployment');
const NOW = 1_000;
const BODY = { s: 'session-1', p: 5173, u: 'user-1', o: 'org-1', e: NOW + 1 };

/** A cookie signed with the right key, whatever its body holds. */
function signed(body: unknown): string {
  const encoded = Buffer.from(JSON.stringify(body)).toString('base64url');
  return `${encoded}.${createHmac('sha256', KEY).update(encoded).digest('base64url')}`;
}

describe('verifyPreviewCookie', () => {
  it('reads the claim of a well-formed body', () => {
    expect(verifyPreviewCookie(KEY, signed(BODY), NOW)).toEqual({
      sessionId: 'session-1',
      port: 5173,
      userId: 'user-1',
      organizationId: 'org-1',
      expiresAt: NOW + 1,
    });
  });

  // What breaks this: a good signature taken for a good body, so a cookie of
  // another version opens a preview with a session, reader or port of undefined.
  it.each([
    ['no session', { ...BODY, s: undefined }],
    ['a reader that is a number', { ...BODY, u: 1 }],
    ['no workspace', { ...BODY, o: null }],
    ['a port written as text', { ...BODY, p: '5173' }],
    ['an expiry written as text', { ...BODY, e: '9999999999999' }],
    ['no body at all', null],
    ['a list', [BODY]],
  ])('reads a signed body with %s as no claim', (_wrong, body) => {
    expect(verifyPreviewCookie(KEY, signed(body), NOW)).toBeNull();
  });
});
