import type { DeviceAccount, LoginDto, RegisterDto } from '@oppenheimer/shared';
import { inject, injectable } from 'inversify';
import { TOKENS } from '../../di/tokens';
import type { ActiveAccountService } from '../active-account/active-account.service';
import {
  ANALYTICS_EVENTS,
  type AnalyticsEvent,
  type AuthMethod,
} from '../analytics/analytics.events';
import type { AnalyticsService } from '../analytics/analytics.service';
import type { IStorageService } from '../core/storage.service';
import type { ErrorReportingService } from '../error-reporting/error-reporting.service';
import type { SocialAuthIntent, SocialProvider } from './auth.client';
import type { AuthRepository } from './auth.repository';
import type { AuthStore } from './auth.state';

/**
 * Marks that an OAuth redirect is in flight. Social sign-in navigates the
 * browser away from the app, so the event can't be captured at the call site —
 * it has to be recorded when the user lands back.
 */
const PENDING_SOCIAL_LOGIN_KEY = 'oppenheimer.pending-social-login';

@injectable()
export class AuthService {
  /**
   * Bumped whenever the current identity stops being valid: logout or session
   * expiry.
   *
   * `trackAuthenticated` resolves the user asynchronously and is deliberately
   * not awaited, so a fast logout can land while that lookup is still in
   * flight. Without this guard the late continuation would re-identify the
   * browser as the user who just signed out and emit their sign-in event after
   * the sign-out — on a shared device, attributing the next person's activity
   * to the previous account.
   */
  private identityEpoch = 0;

  constructor(
    @inject(TOKENS.AuthRepository)
    private readonly authRepository: AuthRepository,
    @inject(TOKENS.AuthStore)
    public readonly store: AuthStore,
    @inject(TOKENS.AnalyticsService)
    private readonly analytics: AnalyticsService,
    /**
     * The device's store, not the account's: the OAuth marker is written by
     * the tab before a sign-in and read after it, possibly as another account.
     */
    @inject(TOKENS.DeviceStorageService)
    private readonly storage: IStorageService,
    @inject(TOKENS.ErrorReportingService)
    private readonly errors: ErrorReportingService,
    @inject(TOKENS.ActiveAccountService)
    private readonly activeAccount: ActiveAccountService,
  ) {}

  /**
   * A sign-in from this tab, the first on the device or Add another account:
   * the tab then acts as the account it signed in (the device's default
   * after it), whatever account it was on before.
   */
  async login(dto: LoginDto): Promise<void> {
    await this.activeAccount.beforeSignIn();
    await this.authRepository.login(dto.email, dto.password).catch((error: unknown) => {
      this.activeAccount.signInFailed();
      throw error;
    });
    await this.activeAccount.resolve({ signedIn: true });
    this.store.setState({ isAuthenticated: true });
    void this.clearPendingSocialLogin();
    this.trackAuthenticated(ANALYTICS_EVENTS.USER_SIGNED_IN, 'password');
  }

  async register(dto: RegisterDto): Promise<void> {
    await this.activeAccount.beforeSignIn();
    await this.authRepository.register(dto).catch((error: unknown) => {
      this.activeAccount.signInFailed();
      throw error;
    });
    await this.activeAccount.resolve({ signedIn: true });
    this.store.setState({ isAuthenticated: true });
    void this.clearPendingSocialLogin();
    this.trackAuthenticated(ANALYTICS_EVENTS.USER_SIGNED_UP, 'password');
  }

  async socialLogin(provider: SocialProvider, intent?: SocialAuthIntent): Promise<void> {
    // Written before the redirect, consumed by `restoreSession()` when the
    // provider sends the user back. Best-effort: if storage is unavailable the
    // sign-in still works, it just goes uncounted.
    await this.storage.set(PENDING_SOCIAL_LOGIN_KEY, provider).catch(() => {});
    await this.activeAccount.beforeSignIn();
    await this.authRepository.socialLogin(provider, intent);
  }

  /**
   * Runs on app start, and after a switch of account. Settles which of the
   * device's accounts the tab acts as, then reads its session. Returns that
   * user's id, or `null` when no account is signed in. The caller uses it to
   * decide whether a persisted query cache from an earlier run still belongs
   * to the account the tab is now.
   */
  async restoreSession(): Promise<string | null> {
    const account = await this.activeAccount.resolve();
    const session = account ? await this.authRepository.getSession() : null;
    this.store.setState({ isAuthenticated: Boolean(session) });

    if (!session) return null;

    // Re-attach the identity to the analytics client on every app start, but
    // without an event — restoring a session is not a new sign-in, and
    // counting it as one would inflate the metric on every page load.
    this.identify(session.user);
    await this.captureCompletedSocialLogin();

    return session.user.id;
  }

  async forgotPassword(email: string): Promise<void> {
    await this.authRepository.forgotPassword(email);
    this.analytics.capture(ANALYTICS_EVENTS.PASSWORD_RESET_REQUESTED);
  }

  async resetPassword(token: string, password: string): Promise<void> {
    await this.authRepository.resetPassword(token, password);
    this.analytics.capture(ANALYTICS_EVENTS.PASSWORD_RESET_COMPLETED);
  }

  /**
   * A new verification link, to the signed-in account's own address, which
   * it answers so the screen can say where the link went. Asked of the
   * session rather than the screen: Better Auth refuses any other address.
   */
  async sendVerificationEmail(): Promise<string> {
    const session = await this.authRepository.getSession();
    // Only a signed-in screen offers it; the screen shows its own sentence.
    if (!session) throw new Error('No signed-in account to send a verification link to');
    await this.authRepository.sendVerificationEmail(session.user.email);
    return session.user.email;
  }

  /**
   * Log out of the tab's account only: the device's other accounts stay
   * signed in, and the tab moves to the default of those (which it answers)
   * or, when it was the last, to signed out (null).
   */
  async logout(): Promise<DeviceAccount | null> {
    // Captured before the tab moves: the move resets the analytics identity,
    // and the event belongs to the account that signed out.
    this.analytics.capture(ANALYTICS_EVENTS.USER_SIGNED_OUT);
    const next = await this.activeAccount.signOut();
    if (!next) this.signedOut();
    return next;
  }

  /** Sign out of all accounts on this device, in every tab. */
  async logoutAll(): Promise<void> {
    this.analytics.capture(ANALYTICS_EVENTS.USER_SIGNED_OUT);
    await this.activeAccount.signOutAll();
    this.signedOut();
  }

  private signedOut(): void {
    this.store.setState({ isAuthenticated: false });

    // Invalidate any identify/capture still in flight from a recent sign-in
    // before touching analytics, so it can't land after the reset below.
    this.identityEpoch += 1;
    void this.clearPendingSocialLogin();
    this.analytics.reset();
    this.errors.setUser(null);
  }

  /**
   * The server stopped honouring the session (expired, or revoked from another
   * device) while the app still believed in it.
   *
   * Not a logout: there is nothing left to sign out of, and the analytics
   * identity is kept because the same person will most likely sign back in.
   * The router's guards read the flipped store and send the user to /login.
   *
   * Returns whether the store changed, so a burst of failing queries expires
   * the session once.
   */
  expireSession(): boolean {
    if (!this.store.getState().isAuthenticated) return false;
    this.store.setState({ isAuthenticated: false });
    this.identityEpoch += 1;
    return true;
  }

  /**
   * The marker is cleared first so a reload can't double-count it. Note this
   * reports `USER_SIGNED_IN` for both new and returning users — the OAuth
   * callback carries nothing that distinguishes them; providers derive
   * first-seen from `identify()` instead.
   */
  private async captureCompletedSocialLogin(): Promise<void> {
    const provider = await this.storage.get(PENDING_SOCIAL_LOGIN_KEY).catch(() => null);
    if (!provider) return;

    await this.storage.remove(PENDING_SOCIAL_LOGIN_KEY).catch(() => {});
    this.analytics.capture(ANALYTICS_EVENTS.USER_SIGNED_IN, {
      method: provider as AuthMethod,
    });
  }

  /**
   * Drops an abandoned OAuth marker. Without this, a user who bails out of the
   * provider screen and later signs in with a password would have that login
   * reported as a social one on the next app start.
   */
  private clearPendingSocialLogin(): Promise<void> {
    return this.storage.remove(PENDING_SOCIAL_LOGIN_KEY).catch(() => {});
  }

  /**
   * Deliberately not awaited: learning the user id costs a `getSession()`
   * round-trip, and analytics must never sit in the critical path of a login.
   * The caller's promise resolves as soon as auth itself is done; the identify
   * call lands a moment later.
   */
  private trackAuthenticated(event: AnalyticsEvent, method: AuthMethod): void {
    const epoch = this.identityEpoch;

    void this.authRepository
      .getSession()
      .then((session) => {
        if (epoch !== this.identityEpoch) return;

        if (session) {
          this.identify(session.user);
        }
        this.analytics.capture(event, { method });
      })
      .catch(() => {
        if (epoch !== this.identityEpoch) return;

        // The session lookup is best-effort. Still record the event so the
        // funnel isn't silently missing a conversion, just without identity.
        this.analytics.capture(event, { method });
      });
  }

  /** Error reports get the id alone; analytics gets the person's name and address. */
  private identify(user: { id: string; email: string; firstName: string; lastName: string }): void {
    this.errors.setUser(user.id);
    this.analytics.identify(user.id, {
      email: user.email,
      name: `${user.firstName} ${user.lastName}`.trim(),
    });
  }
}
