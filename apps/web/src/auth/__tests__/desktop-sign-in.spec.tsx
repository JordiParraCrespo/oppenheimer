import { activeAccountStore } from '@oppenheimer/frontend-core';
import { ACCOUNT_HEADER } from '@oppenheimer/shared';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { webAuthClient } from '@/lib/auth-client';
import { desktopHandover, verifierCookieName } from '../lib/desktop-sign-in';
import { desktopSignInSearchSchema } from '../lib/search';
import { DesktopSignInScreen } from '../screens/desktop-sign-in';
import { FinishDesktopSignInScreen } from '../screens/finish-desktop-sign-in';

/**
 * The console's half of signing the desktop app in. What breaks this: a browser
 * that hands a code to a link nobody pressed a button for, a code sent anywhere
 * but this computer, a page that stays on "taking you back" after a refusal, and
 * a new account that skips its first-run steps in the app.
 */

const navigate = vi.hoisted(() => vi.fn());
const leaveFor = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { exists: () => false } }),
}));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => navigate,
}));
const activeAccount = vi.hoisted(() => ({ beforeSignIn: vi.fn(), signInFailed: vi.fn() }));
vi.mock('@oppenheimer/frontend-core/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@oppenheimer/frontend-core/react')>()),
  useOppenheimerApp: () => ({ activeAccount }),
}));
vi.mock('@oppenheimer/frontend-web', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@oppenheimer/frontend-web')>()),
  leaveFor,
  SocialLoginButtons: ({ intent }: { intent: string }) => <button type="button">{intent}</button>,
}));

const REQUEST = { challenge: 'c'.repeat(43), state: 'the-state', port: 45454 };
const PAGE = `/desktop-sign-in?challenge=${REQUEST.challenge}&state=the-state&port=45454`;

/** Better Auth's client keeps the `fetch` it finds when it loads, so it is replaced before that. */
const api = vi.hoisted(() => {
  const fake = {
    answer: () => Response.json({}),
    headers: new Headers(),
    asked: [] as { path: string; body: Record<string, unknown> }[],
  };
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input, window.location.origin);
    fake.asked.push({ path: url.pathname, body: JSON.parse(String(init?.body ?? '{}')) });
    fake.headers = new Headers(init?.headers);
    return fake.answer();
  });
  return fake;
});

const CODE = () => Response.json({ code: 'the-code' });
const REFUSED = () => Response.json({ message: 'no' }, { status: 400 });

beforeEach(() => {
  api.asked = [];
  api.answer = CODE;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  activeAccountStore.setState({ accountId: null });
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

/** Presses a provider on `page`, and answers the two addresses the provider may return to. */
async function pressProvider(page: string, intent: 'sign-in' | 'sign-up' = 'sign-in') {
  window.history.replaceState(null, '', page);
  api.answer = () => Response.json({ redirect: false });
  await webAuthClient.signInSocial('google', intent);
  api.answer = CODE;
  const { callbackURL, errorCallbackURL } = api.asked.splice(0)[0].body as Record<string, string>;
  return { success: new URL(callbackURL), failure: new URL(errorCallbackURL) };
}

const searchOf = (url: URL) =>
  desktopSignInSearchSchema.parse(Object.fromEntries(url.searchParams));

describe('a provider pressed on the desktop page', () => {
  it('returns to the page with the request of the app, whatever the last try left', async () => {
    const { success, failure } = await pressProvider(`${PAGE}&error=access_denied&returned=old`);

    expect(searchOf(success)).toMatchObject({ ...REQUEST, intent: 'sign-in' });
    expect(searchOf(success).error).toBeUndefined();
    expect(searchOf(success).returned).not.toBe('old');
    expect(failure.pathname).toBe('/desktop-sign-in');
    expect(success.searchParams.get('signed-in')).toBe('1');
    expect(searchOf(failure)).toEqual({ ...REQUEST, intent: 'sign-in' });
    expect(failure.searchParams.has('signed-in')).toBe(false);
  });

  it('leaves every other page its own returns', async () => {
    const { success, failure } = await pressProvider('/login');

    expect(success.pathname).toBe('/');
    expect(failure.pathname).toBe('/login');

    const signUp = await pressProvider('/register', 'sign-up');
    expect(signUp.success.pathname).toBe('/onboarding/workspace');
    expect(signUp.failure.pathname).toBe('/register');
  });
});

describe('the sign-in handed to the app', () => {
  it('is a code for its challenge, sent to this computer alone', async () => {
    const { success } = await pressProvider(PAGE, 'sign-up');
    const address = await desktopHandover(REQUEST, {
      returned: searchOf(success).returned as string,
      intent: 'sign-up',
    });

    expect(api.asked).toEqual([
      { path: '/api/auth/desktop-sign-in/code', body: { challenge: REQUEST.challenge } },
    ]);
    expect(address).toBe('http://127.0.0.1:45454/?code=the-code&state=the-state&intent=sign-up');
  });

  it('is of the account this tab signed in, whatever another tab did since', async () => {
    const { success } = await pressProvider(PAGE);
    activeAccountStore.setState({ accountId: 'ada' });
    await desktopHandover(REQUEST, {
      returned: searchOf(success).returned as string,
      intent: 'sign-in',
    });
    expect(api.headers.get(ACCOUNT_HEADER)).toBe('ada');
  });

  it('can be made again by a reload when the request failed', async () => {
    const { success } = await pressProvider(PAGE);
    const returned = searchOf(success).returned as string;
    api.answer = REFUSED;
    await expect(desktopHandover(REQUEST, { returned, intent: 'sign-in' })).rejects.toThrow();
    api.answer = CODE;
    await expect(desktopHandover(REQUEST, { returned, intent: 'sign-in' })).resolves.toContain(
      'code=the-code',
    );
  });

  it('is made once for each press, and never for a mark this tab did not make', async () => {
    const { success } = await pressProvider(PAGE);
    const returned = searchOf(success).returned as string;
    await expect(
      desktopHandover(REQUEST, { returned: 'forged', intent: 'sign-in' }),
    ).rejects.toMatchObject({ code: 'DESKTOP_CLIENT_002' });
    await desktopHandover(REQUEST, { returned, intent: 'sign-in' });
    api.asked = [];

    for (const mark of [returned, 'forged']) {
      await expect(
        desktopHandover(REQUEST, { returned: mark, intent: 'sign-in' }),
      ).rejects.toMatchObject({ code: 'DESKTOP_CLIENT_002' });
    }
    expect(api.asked).toEqual([]);
  });

  it('says the API was not reached as no answer, not as a refusal', async () => {
    const { success } = await pressProvider(PAGE);
    api.answer = () => {
      throw new TypeError('Failed to fetch');
    };
    await expect(
      desktopHandover(REQUEST, {
        returned: searchOf(success).returned as string,
        intent: 'sign-in',
      }),
    ).rejects.toMatchObject({ code: 'DESKTOP_CLIENT_001', status: undefined });
  });
});

describe('DesktopSignInScreen', () => {
  const draw = (url: URL | string) =>
    render(<DesktopSignInScreen search={searchOf(new URL(url, window.location.origin))} />);

  it('offers the providers, and says so when the app did not open it', () => {
    draw(PAGE);
    expect(screen.getByRole('button', { name: 'sign-in' })).toBeTruthy();
    cleanup();
    draw('/desktop-sign-in?port=80');
    expect(screen.getByText('auth.desktop.invalidTitle')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each([
    `/desktop-sign-in?challenge=${REQUEST.challenge}&state=s&port=80`,
    `/desktop-sign-in?challenge=${REQUEST.challenge}&state=s&port=70000`,
    `/desktop-sign-in?challenge=${REQUEST.challenge}&port=45454`,
    '/desktop-sign-in?challenge=short&state=s&port=45454',
  ])('takes no part of a request for one: %s', (address) => {
    draw(`${address}&returned=mark`);
    expect(screen.getByText('auth.desktop.invalidTitle')).toBeTruthy();
    expect(api.asked).toEqual([]);
  });

  it('hands nothing over on a failed return, whatever else its address says', () => {
    draw(`${PAGE}&error=access_denied&returned=mark`);
    // Not the sentence that offers the email form, which is not here.
    expect(screen.getByText('auth.desktop.notCompleted')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'sign-in' })).toBeTruthy();
    expect(api.asked).toEqual([]);
  });

  it('offers to make the account when the identity has none here', () => {
    draw(`${PAGE}&error=signup_disabled`);
    expect(screen.getByText('auth.oauth.noAccount')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'sign-up' })).toBeTruthy();
  });

  it('goes back to the app', async () => {
    const { success } = await pressProvider(PAGE);
    draw(success);
    expect(screen.getByRole('status').textContent).toBe('auth.desktop.returning');
    await waitFor(() => expect(leaveFor).toHaveBeenCalledOnce());
    expect(leaveFor).toHaveBeenCalledWith(
      'http://127.0.0.1:45454/?code=the-code&state=the-state&intent=sign-in',
    );
  });

  it('shows a refused code with the providers to try again', async () => {
    const { success } = await pressProvider(PAGE);
    api.answer = REFUSED;
    draw(success);
    expect(await screen.findByText('auth.desktop.failed')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'sign-in' })).toBeTruthy();
    expect(leaveFor).not.toHaveBeenCalled();
  });

  it('offers no provider for a sign-in handed over before, whose app listens no more', async () => {
    const { success } = await pressProvider(PAGE);
    draw(success);
    await waitFor(() => expect(leaveFor).toHaveBeenCalledOnce());
    cleanup();

    // Back, from the page the app left the tab on.
    draw(success);
    expect(await screen.findByText('errors.byCode.DESKTOP_CLIENT_002')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(leaveFor).toHaveBeenCalledOnce();
  });

  it('sends the reader to the app once it has the code', () => {
    draw('/desktop-sign-in?sent=1');
    expect(screen.getByText('auth.desktop.doneTitle')).toBeTruthy();
  });
});

describe('FinishDesktopSignInScreen', () => {
  const HASH = 'code=the-code';
  const COOKIE = 'oppenheimer-desktop-sign-in';

  const leaveSecret = (value: string, age = 60) => {
    // biome-ignore lint/suspicious/noDocumentCookie: what the page reads, and jsdom has no Cookie Store.
    document.cookie = `${COOKIE}=${value}; path=/; max-age=${age}`;
  };
  beforeEach(() => leaveSecret('the-secret'));
  afterEach(() => leaveSecret('', 0));

  it.each([
    ['sign-in', '/'],
    ['sign-up', '/onboarding/workspace'],
    ['else', '/'],
  ])('lands a %s on %s, as a finished provider sign-in', async (intent, path) => {
    // The tab takes the account only if it marked the sign-in before it was made.
    activeAccount.beforeSignIn.mockImplementation(async () => {
      expect(api.asked).toEqual([]);
    });
    render(<FinishDesktopSignInScreen hash={`${HASH}&intent=${intent}`} signedIn={false} />);
    await waitFor(() => expect(leaveFor).toHaveBeenCalledOnce());
    expect(activeAccount.beforeSignIn).toHaveBeenCalledOnce();
    expect(activeAccount.signInFailed).not.toHaveBeenCalled();
    expect(api.asked).toEqual([
      {
        path: '/api/auth/desktop-sign-in/exchange',
        body: { code: 'the-code', verifier: 'the-secret' },
      },
    ]);
    expect(document.cookie).not.toContain(COOKIE);
    const [address, options] = leaveFor.mock.calls[0];
    expect(new URL(address).pathname).toBe(path);
    expect(new URL(address).searchParams.get('signed-in')).toBe('1');
    expect(options).toEqual({ replace: true });
  });

  it.each([
    [false, { error: 'desktop_sign_in_failed' }],
    [true, { error: 'desktop_sign_in_failed', add: true }],
  ])('says a refused code on the sign-in form, once (signed in: %s)', async (signedIn, search) => {
    api.answer = REFUSED;
    const { rerender } = render(<FinishDesktopSignInScreen hash={HASH} signedIn={signedIn} />);
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({ to: '/login', search, replace: true }),
    );
    expect(activeAccount.signInFailed).toHaveBeenCalledOnce();
    // The address moves on before the page does.
    rerender(<FinishDesktopSignInScreen hash="" signedIn={signedIn} />);
    await waitFor(() => expect(api.asked).toHaveLength(1));
    expect(navigate).toHaveBeenCalledOnce();
    expect(leaveFor).not.toHaveBeenCalled();
  });

  // The names the app writes: `apps/desktop/sign-in.test.cjs` holds the other end.
  it('reads the cookie by the name the app gives it', () => {
    expect(verifierCookieName('https:')).toBe('__Host-oppenheimer-desktop-sign-in');
    expect(verifierCookieName('http:')).toBe(COOKIE);
  });

  // Breaks when a link alone signs the browser that opens it in to the account
  // of whoever made the link.
  it('exchanges nothing in a window the app did not leave its secret in', async () => {
    leaveSecret('', 0);
    render(<FinishDesktopSignInScreen hash={`${HASH}&verifier=theirs`} signedIn={false} />);
    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(api.asked).toEqual([]);
    expect(leaveFor).not.toHaveBeenCalled();
  });
});
