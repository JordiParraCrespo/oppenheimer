/**
 * The one walk over a device's signed session cookies that account selection,
 * the device-accounts façade and the rate limiter's session bucket all read.
 * What each does with the walk is `account-selection.adapter.spec.ts` and
 * `device-accounts.integration.spec.ts`.
 */
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { DEVICE_ACCOUNTS_MAX } from '@oppenheimer/shared';
import {
  appendDeviceCookies,
  multiCookieName,
  signCookieValue,
  signedDeviceCookies,
} from '../infrastructure/device-cookies.util';

const MAIN = 'better-auth.session_token';
const cookie = { name: MAIN, secret: 'unit-test-secret' };
const token = (n: number) => `Token${String(n).padStart(27, '0')}`;
const multi = (t: string, secret = cookie.secret) =>
  `${multiCookieName(MAIN, t)}=${signCookieValue(t, secret)}`;

describe('signedDeviceCookies', () => {
  it('keeps the main cookie and the multi cookies whose signatures verify, in order', () => {
    const header = [
      `${MAIN}=${signCookieValue(token(1), cookie.secret)}`,
      multi(token(1)),
      multi(token(2), 'another-secret'),
      'theme=dark',
      multi(token(3)),
    ].join('; ');
    const { main, multis } = signedDeviceCookies(header, cookie);
    expect(main?.token).toBe(token(1));
    expect(multis.map((entry) => entry.token)).toEqual([token(1), token(3)]);
  });

  it('drops a forged main cookie', () => {
    const header = `${MAIN}=${signCookieValue(token(1), 'another-secret')}`;
    expect(signedDeviceCookies(header, cookie).main).toBeNull();
  });

  // Breaks when the same token under a second cookie name is read twice: a
  // stuffed jar would then cost a session read per copy.
  it('keeps one multi cookie per token', () => {
    const header = [
      multi(token(1)),
      `${MAIN}_multi-copy=${signCookieValue(token(1), cookie.secret)}`,
    ].join('; ');
    expect(signedDeviceCookies(header, cookie).multis).toHaveLength(1);
  });

  it('keeps no more multi cookies than a device may hold', () => {
    const header = Array.from({ length: DEVICE_ACCOUNTS_MAX + 3 }, (_, n) => multi(token(n))).join(
      '; ',
    );
    expect(signedDeviceCookies(header, cookie).multis).toHaveLength(DEVICE_ACCOUNTS_MAX);
  });
});

describe('appendDeviceCookies', () => {
  // Breaks when a cookie the answer already sets is lost to the device's own.
  it.each([
    ['none', undefined, []],
    ['one', 'theme=dark', ['theme=dark']],
    ['several', ['theme=dark', 'lang=es'], ['theme=dark', 'lang=es']],
  ])('keeps what the answer already sets: %s', (_, existing, kept) => {
    const response = new ServerResponse(new IncomingMessage(new Socket()));
    if (existing !== undefined) response.setHeader('set-cookie', existing);

    appendDeviceCookies(response, ['sid=1']);

    expect(response.getHeader('set-cookie')).toEqual([...kept, 'sid=1']);
  });
});
