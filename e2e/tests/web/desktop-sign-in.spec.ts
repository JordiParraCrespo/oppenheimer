import { createHash, randomBytes } from 'node:crypto';
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';
import { provisionedUser, signInAs } from '../../support/web';

/**
 * Signing the desktop app in from the system browser: two browser contexts
 * stand for the browser and for the app's window, and a route on the loopback
 * address for the port the app listens on. The provider itself is not driven:
 * `providerAnswers` sends the tab straight to the return the page asked for.
 * The app's own half is `apps/desktop/sign-in.test.cjs`.
 */

const PORT = 45_454;
/** A round trip is three full loads of the console in one click. */
const ROUND_TRIP = { timeout: 30_000 };

test.describe.configure({ timeout: 120_000 });

function appRequest() {
  const verifier = randomBytes(32).toString('base64url');
  const state = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return {
    verifier,
    state,
    page: `/desktop-sign-in?${new URLSearchParams({ challenge, state, port: String(PORT) })}`,
  };
}

/** Both providers offered, whatever this deployment has keys for. */
async function offerProviders(page: Page) {
  await page.route('**/health/capabilities', async (route) => {
    const response = await route.fetch();
    const capabilities = { ...(await response.json()), google_oauth: true, github_oauth: true };
    await route.fulfill({ response, json: capabilities });
  });
}

type SocialSignIn = { callbackURL: string; errorCallbackURL: string; requestSignUp: boolean };

/** What the page asks Better Auth for, answered with the return `pick` chooses. */
async function providerAnswers(page: Page, pick: (body: SocialSignIn) => string) {
  const asked: SocialSignIn[] = [];
  await page.route('**/api/auth/sign-in/social', async (route) => {
    const body = route.request().postDataJSON() as SocialSignIn;
    asked.push(body);
    await route.fulfill({ json: { url: pick(body), redirect: true } });
  });
  return asked;
}

/** The app's port: keeps the address the browser came back to, and sends the tab on as the app does. */
async function listen(context: BrowserContext, webUrl: string) {
  const knocks: URL[] = [];
  await context.route(`http://127.0.0.1:${PORT}/**`, async (route) => {
    knocks.push(new URL(route.request().url()));
    await route.fulfill({ status: 302, headers: { location: `${webUrl}/desktop-sign-in?sent=1` } });
  });
  return knocks;
}

/** The app's own window: a browser of its own. */
const openApp = async (browser: Browser) => (await browser.newContext()).newPage();

/** What the app does with the browser's answer: leaves its secret in the window, and opens the page. */
async function finishIn(window: Page, url: string, verifier: string, answer: URL) {
  await window
    .context()
    .addCookies([{ name: 'oppenheimer-desktop-sign-in', value: verifier, url }]);
  const { code, intent } = Object.fromEntries(answer.searchParams);
  await window.goto(`${url}/desktop-sign-in/finish#${new URLSearchParams({ code, intent })}`);
}

const failed = (url: string, code: string) => `${url}&error=${code}`;

test('a sign-in made in the browser signs the app in, and only once', async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  const { user } = await provisionedUser('desktop');
  await signInAs(page, user);
  await offerProviders(page);
  await providerAnswers(page, ({ callbackURL }) => callbackURL);
  const knocks = await listen(context, baseURL as string);
  const request = appRequest();

  await page.goto(request.page);
  await page.getByRole('button', { name: 'Continue with Google' }).click(ROUND_TRIP);
  await expect(page.getByRole('heading', { name: 'Go back to the desktop app' })).toBeVisible(
    ROUND_TRIP,
  );
  expect(knocks).toHaveLength(1);
  expect(knocks[0].searchParams.get('state')).toBe(request.state);

  const appWindow = await openApp(browser);
  await finishIn(appWindow, baseURL as string, request.verifier, knocks[0]);
  await expect(appWindow).toHaveURL(/\/inbox/, ROUND_TRIP);
  // The browser stays signed in, on a session of its own.
  await page.goto('/inbox');
  await expect(page).toHaveURL(/\/inbox/);

  const other = await openApp(browser);
  await finishIn(other, baseURL as string, request.verifier, knocks[0]);
  await expect(other).toHaveURL(/\/login/);
  await expect(other.getByText(/sign-in didn't complete/i)).toBeVisible();
});

test('a provider account with no account here makes one, and the app opens first-run', async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  const { user } = await provisionedUser('desktopnew');
  await signInAs(page, user);
  await offerProviders(page);
  const asked = await providerAnswers(page, (body) =>
    body.requestSignUp ? body.callbackURL : failed(body.errorCallbackURL, 'signup_disabled'),
  );
  const knocks = await listen(context, baseURL as string);
  const request = appRequest();

  await page.goto(request.page);
  await page.getByRole('button', { name: 'Continue with GitHub' }).click(ROUND_TRIP);
  await expect(page.getByText(/no account here for that sign-in yet/i)).toBeVisible();
  await page.getByRole('button', { name: 'Continue with GitHub' }).click();
  await expect(page.getByRole('heading', { name: 'Go back to the desktop app' })).toBeVisible(
    ROUND_TRIP,
  );
  expect(asked.map(({ requestSignUp }) => requestSignUp)).toEqual([false, true]);

  const appWindow = await openApp(browser);
  await finishIn(appWindow, baseURL as string, request.verifier, knocks[0]);
  await expect(appWindow).toHaveURL(/\/onboarding\/workspace/, ROUND_TRIP);
});

// What breaks this: loading the finish page spends the mark the button left, so
// the window stays on the account it had and the new one is only in the menu.
test('the app takes an account added beside the one it has, and keeps its own when that fails', async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  const added = await provisionedUser('desktopadded');
  const first = await provisionedUser('desktopfirst');
  await signInAs(page, added.user);
  await offerProviders(page);
  await providerAnswers(page, ({ callbackURL }) => callbackURL);
  const knocks = await listen(context, baseURL as string);
  const request = appRequest();
  await page.goto(request.page);
  await page.getByRole('button', { name: 'Continue with Google' }).click(ROUND_TRIP);
  await expect.poll(() => knocks.length, ROUND_TRIP).toBe(1);

  const appWindow = await openApp(browser);
  await signInAs(appWindow, first.user);
  await appWindow.goto('/inbox');
  const asAdded = appWindow.waitForRequest(
    (sent) => sent.headers()['x-oppenheimer-account'] === added.userId,
    ROUND_TRIP,
  );
  await finishIn(appWindow, baseURL as string, request.verifier, knocks[0]);
  await asAdded;

  await finishIn(appWindow, baseURL as string, request.verifier, knocks[0]);
  await expect(appWindow).toHaveURL(/\/login\?.*add=/, ROUND_TRIP);
  await expect(appWindow.getByText(/sign-in didn't complete/i)).toBeVisible();
});

test('a sign-in cancelled at the provider can be tried again from the same page', async ({
  page,
  context,
  baseURL,
}) => {
  const { user } = await provisionedUser('desktopcancel');
  await signInAs(page, user);
  await offerProviders(page);
  let cancelled = false;
  await providerAnswers(page, (body) => {
    if (cancelled) return body.callbackURL;
    cancelled = true;
    return failed(body.errorCallbackURL, 'access_denied');
  });
  const knocks = await listen(context, baseURL as string);

  await page.goto(appRequest().page);
  await page.getByRole('button', { name: 'Continue with Google' }).click(ROUND_TRIP);
  await expect(page.getByText(/sign-in didn't complete/i)).toBeVisible();
  expect(knocks).toHaveLength(0);
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByRole('heading', { name: 'Go back to the desktop app' })).toBeVisible(
    ROUND_TRIP,
  );
  expect(knocks).toHaveLength(1);
});

// What breaks this: a browser signed in to the console handing a code to any
// program on the computer that opens a link, with nobody at the keyboard.
test('a link that claims to be a finished sign-in hands nothing to the app', async ({
  page,
  context,
  baseURL,
}) => {
  const { user } = await provisionedUser('desktoplink');
  await signInAs(page, user);
  const knocks = await listen(context, baseURL as string);
  let codes = 0;
  page.on('request', (request) => {
    if (request.url().includes('/desktop-sign-in/code')) codes += 1;
  });

  await page.goto(`${appRequest().page}&returned=forged`);
  await expect(page.getByText(/already used, or was started somewhere else/i)).toBeVisible();
  expect(codes).toBe(0);
  expect(knocks).toHaveLength(0);
});

test('the page says where to start when the app did not open it', async ({ page }) => {
  await page.goto('/desktop-sign-in');
  await expect(page.getByRole('heading', { name: 'Start from the desktop app' })).toBeVisible();
});
