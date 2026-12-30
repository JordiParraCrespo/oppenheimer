import type {
  AnalyticsProperties,
  AnalyticsTraits,
  IAnalyticsClient,
} from '@oppenheimer/frontend-core';
import { sanitizeUrlProperties } from '@oppenheimer/frontend-core';
import type { CaptureResult, PostHog } from 'posthog-js';

/**
 * Scrubs query strings out of the URL properties PostHog attaches to every
 * event — `$current_url`, `$referrer` and their `$initial_` variants, on
 * autocapture events the app never raises itself as well as its own. Sending
 * only the pathname from `pageView()` does not cover those, so without this a
 * route like `/reset-password?token=…` leaks the token.
 *
 * Wired to `before_send`, which runs last, after PostHog has extracted UTM
 * parameters into their own properties — campaign attribution survives.
 */
function stripUrlSecrets(result: CaptureResult | null): CaptureResult | null {
  if (!result) return result;

  result.properties = sanitizeUrlProperties(result.properties);
  return result;
}

/**
 * The SDK is loaded with a dynamic `import()`, in its own chunk fetched only
 * when a project key is configured, keeping ~50KB of vendor JavaScript off the
 * critical path of the marketing and auth pages. The DI container is built
 * synchronously, so calls made before the SDK arrives are queued and replayed.
 *
 * PostHog's own flag loading is off because the API evaluates flags: no
 * `/flags` request per page load, and an ad blocker that eats PostHog cannot
 * change what the product shows.
 */
class PostHogAnalyticsClient implements IAnalyticsClient {
  private posthog: PostHog | null = null;
  /** Calls made before the SDK arrived; `null` once the SDK loaded or failed to. */
  private pending: Array<(posthog: PostHog) => void> | null = [];

  constructor(
    private readonly apiKey: string,
    private readonly host: string,
  ) {
    void this.load();
  }

  private async load(): Promise<void> {
    let sdk: PostHog;
    try {
      const { default: posthog } = await import('posthog-js');

      posthog.init(this.apiKey, {
        api_host: this.host,
        // `PageViewTracker` sends them per navigation; PostHog's own capture
        // sees only the first hard load of a SPA.
        capture_pageview: false,
        // In memory: a device's tabs can act as different accounts, and a
        // shared `localStorage` identity would label one tab's events with
        // another tab's account. Each load identifies the tab's own.
        persistence: 'memory',
        before_send: stripUrlSecrets,
        advanced_disable_feature_flags: true,
      });

      sdk = posthog;
    } catch (error) {
      // A blocked or failed SDK load must not break the app, and it is never
      // retried: drop what was queued and every call after it, so a
      // long-lived tab behaves as the no-op client instead of holding events
      // for a client that never arrives.
      this.pending = null;
      console.warn('[analytics] PostHog failed to load', error);
      return;
    }
    // Replayed outside the try above: a call that throws is that call's
    // failure, not a failed load, and the SDK is up.
    const queued = this.pending ?? [];
    this.pending = null;
    this.posthog = sdk;
    for (const call of queued) {
      try {
        call(sdk);
      } catch (error) {
        console.warn('[analytics] a queued PostHog call failed', error);
      }
    }
  }

  private enqueue(call: (posthog: PostHog) => void): void {
    if (this.posthog) {
      call(this.posthog);
    } else {
      this.pending?.push(call);
    }
  }

  capture(event: string, properties?: AnalyticsProperties): void {
    this.enqueue((posthog) => posthog.capture(event, properties));
  }

  identify(userId: string, traits?: AnalyticsTraits): void {
    this.enqueue((posthog) => posthog.identify(userId, traits));
  }

  reset(): void {
    this.enqueue((posthog) => posthog.reset());
  }

  pageView(path: string, properties?: AnalyticsProperties): void {
    // `$current_url` is left to PostHog, which reads it from `window.location`
    // and has it sanitized by `before_send` like every other event — overriding
    // it here would make page views the only events carrying a relative path.
    this.enqueue((posthog) => posthog.capture('$pageview', { $pathname: path, ...properties }));
  }
}

/**
 * Builds the analytics client from the environment, or returns `undefined`
 * when no key is set so the app falls back to the no-op client. The boilerplate
 * has to run with no analytics account, so an unset key is a supported state,
 * not a misconfiguration.
 */
export function createWebAnalyticsClient(): IAnalyticsClient | undefined {
  const apiKey = import.meta.env.VITE_POSTHOG_KEY;
  if (!apiKey) return undefined;

  // Defaults to the EU cloud region. Set VITE_POSTHOG_HOST to
  // https://us.i.posthog.com for a US project, or to your own host if
  // self-hosting.
  const host = import.meta.env.VITE_POSTHOG_HOST ?? 'https://eu.i.posthog.com';

  return new PostHogAnalyticsClient(apiKey, host);
}
