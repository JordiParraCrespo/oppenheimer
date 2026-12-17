import type { DeviceAccount } from '@oppenheimer/shared';
import { inject, injectable } from 'inversify';
import { TOKENS } from '../../di/tokens';
import type { AnalyticsService } from '../analytics/analytics.service';
import type { ErrorReportingService } from '../error-reporting/error-reporting.service';
import { adoptLegacyStorage } from './account-storage';
import type { ActiveAccountRepository } from './active-account.repository';
import {
  type AccountNotice,
  type ActiveAccountStore,
  DEVICE_LAST_ACCOUNT_KEY,
  TAB_ACCOUNT_KEY,
} from './active-account.state';
import { deviceStorage, tabStorage, writeIfPossible } from './browser-storage';

/**
 * Set before a sign-in this tab starts (a form, or a provider's redirect),
 * read once when it lands: the tab then takes the account the sign-in made the
 * device's default. It holds the accounts already on the device, so the
 * console can say whether the sign-in added one or found one already there,
 * and the default before it. A sign-in known to have landed (a password the
 * API took, a provider's return marked `confirmed`) takes the default; one
 * not known to have landed takes it only if the default changed, since a
 * provider that sent the person back with an error, or a round trip they
 * abandoned, leaves it as it was, and the tab stays where it was.
 */
const TAKE_DEFAULT_KEY = 'oppenheimer:account.take-default';

/** The channel the tabs of one device tell each other about sign-outs on. */
const DEVICE_ACCOUNTS_CHANNEL = 'oppenheimer:device-accounts';

export type DeviceAccountsMessage =
  | { type: 'signed-out'; userId: string }
  | { type: 'signed-out-all' };

/** The part of `BroadcastChannel` the service uses, so a test can hand it a fake. */
export interface BroadcastChannelLike {
  postMessage(message: DeviceAccountsMessage): void;
  onmessage: ((event: MessageEvent<DeviceAccountsMessage>) => void) | null;
  close(): void;
}

export type BroadcastChannelFactory = (name: string) => BroadcastChannelLike | null;

export const browserChannel: BroadcastChannelFactory = (name) =>
  typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(name);

interface SignInMarker {
  accounts: string[];
  defaultId: string | null;
  confirmed?: boolean;
}

/** The marker a sign-in left, read once; anything unreadable is none. */
function readSignIn(): SignInMarker | null {
  const raw = tabStorage.getItem(TAKE_DEFAULT_KEY);
  tabStorage.removeItem(TAKE_DEFAULT_KEY);
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SignInMarker>;
    return {
      accounts: Array.isArray(parsed.accounts)
        ? parsed.accounts.filter((id): id is string => typeof id === 'string')
        : [],
      defaultId: typeof parsed.defaultId === 'string' ? parsed.defaultId : null,
      confirmed: parsed.confirmed === true,
    };
  } catch {
    return null;
  }
}

function live(accounts: readonly DeviceAccount[]): DeviceAccount[] {
  return accounts.filter((account) => !account.sessionExpired);
}

function defaultOf(accounts: readonly DeviceAccount[]): DeviceAccount | null {
  const signedIn = live(accounts);
  return signedIn.find((account) => account.isDefault) ?? signedIn[0] ?? null;
}

/**
 * Which of the device's accounts a tab acts as: the tab's own if it is still
 * signed in here, else the device's last, else the default. After a sign-in
 * the tab started, the default, which is the account that sign-in made.
 */
export function pickAccount(
  accounts: readonly DeviceAccount[],
  stored: { tab: string | null; last: string | null; takeDefault: boolean },
): DeviceAccount | null {
  if (stored.takeDefault) return defaultOf(accounts);
  const signedIn = live(accounts);
  const byId = (id: string | null) => signedIn.find((account) => account.userId === id);
  return byId(stored.tab) ?? byId(stored.last) ?? defaultOf(accounts);
}

/**
 * The tab's account: which one it is, the device's list, and the moves
 * between them. Every request names the account the store holds (the API
 * client's headers and the streams' query read it), so setting the store is
 * the switch; what a switch must forget (the cache, the open streams and
 * sockets) listens to the store, in `useActiveAccountSync`.
 */
@injectable()
export class ActiveAccountService {
  private channel: BroadcastChannelLike | null = null;

  constructor(
    @inject(TOKENS.ActiveAccountRepository)
    private readonly repository: ActiveAccountRepository,
    @inject(TOKENS.ActiveAccountStore)
    public readonly store: ActiveAccountStore,
    @inject(TOKENS.AnalyticsService)
    private readonly analytics: AnalyticsService,
    @inject(TOKENS.ErrorReportingService)
    private readonly errors: ErrorReportingService,
    @inject(TOKENS.BroadcastChannelFactory)
    private readonly openChannel: BroadcastChannelFactory,
  ) {}

  /**
   * Settles the tab's account on app start, or after a sign-in: null when no
   * account is signed in on the device. A tab whose stored account has left
   * the device falls to another and says which ({@link AccountNotice}).
   */
  async resolve({ signedIn = false }: { signedIn?: boolean } = {}): Promise<DeviceAccount | null> {
    const accounts = await this.listOrNobody();
    const signIn = readSignIn();
    const first = defaultOf(accounts);
    const landed =
      signedIn ||
      (signIn !== null && (signIn.confirmed || (first?.userId ?? null) !== signIn.defaultId));
    const tab = tabStorage.getItem(TAB_ACCOUNT_KEY);
    const picked = pickAccount(accounts, {
      tab,
      last: deviceStorage.getItem(DEVICE_LAST_ACCOUNT_KEY),
      takeDefault: landed,
    });

    if (first) adoptLegacyStorage(first.userId);

    let notice: AccountNotice | null = null;
    if (picked && landed && signIn && signIn.accounts.length > 0) {
      const already = signIn.accounts.includes(picked.userId);
      notice = { kind: already ? 'already-added' : 'added', account: picked };
    } else if (picked && tab !== null && tab !== picked.userId) {
      notice = { kind: 'fell-back', account: picked };
    }

    this.set(picked?.userId ?? null, accounts, notice);
    return picked;
  }

  /**
   * Before a sign-in from this tab: the tab will take whichever account the
   * sign-in lands as. Listing first gives a session from before several
   * accounts were possible a cookie of its own, so the sign-in keeps it on
   * the device rather than replacing it.
   */
  async beforeSignIn(): Promise<void> {
    const accounts = await this.listOrNobody().catch(() => []);
    const marker: SignInMarker = {
      accounts: accounts.map((account) => account.userId),
      defaultId: defaultOf(accounts)?.userId ?? null,
      confirmed: false,
    };
    writeIfPossible(tabStorage, TAKE_DEFAULT_KEY, JSON.stringify(marker));
  }

  /**
   * A provider sent the person back signed in (its success return, not its
   * error one): the sign-in this tab marked landed, even as the account that
   * was already the default.
   */
  confirmSignIn(): void {
    const signIn = readSignIn();
    if (signIn) {
      writeIfPossible(tabStorage, TAKE_DEFAULT_KEY, JSON.stringify({ ...signIn, confirmed: true }));
    }
  }

  /** A sign-in from this tab failed where the tab can see it: nothing landed. */
  signInFailed(): void {
    tabStorage.removeItem(TAKE_DEFAULT_KEY);
  }

  /** The device's accounts afresh, for the switcher. */
  async refresh(): Promise<DeviceAccount[]> {
    const accounts = await this.repository.list();
    this.store.setState({ accounts });
    return accounts;
  }

  /** Switches this tab, and no other, to an account signed in on the device. */
  switchTo(userId: string): void {
    const account = live(this.store.getState().accounts).find((row) => row.userId === userId);
    if (!account || userId === this.store.getState().accountId) return;
    this.set(userId, this.store.getState().accounts, null);
  }

  /**
   * Log out: the tab's account only, never the device's others. The tab
   * moves to the device's default, or to nobody (null) when it was the last.
   */
  async signOut(): Promise<DeviceAccount | null> {
    const leaving = this.store.getState().accountId;
    if (!leaving) return null;
    const remaining = await this.repository.signOut(leaving);
    this.channel?.postMessage({ type: 'signed-out', userId: leaving });
    const next = defaultOf(remaining);
    this.set(next?.userId ?? null, remaining, next ? { kind: 'signed-out', account: next } : null);
    return next;
  }

  /** Sign out of all accounts on this device, in every tab. */
  async signOutAll(): Promise<void> {
    await this.repository.signOutAll();
    this.channel?.postMessage({ type: 'signed-out-all' });
    this.set(null, [], null);
  }

  /**
   * The API refused the tab's account (`AUTH_003`: not signed in on this
   * device any more). Falls to another account and says which; null when
   * none is left and the tab is signed out. Rejects when the list could not
   * be read: a dropped connection is not a sign-out.
   */
  async recover(): Promise<DeviceAccount | null> {
    const accounts = await this.listOrNobody();
    const current = this.store.getState().accountId;
    const still = live(accounts).find((account) => account.userId === current);
    if (still) {
      this.store.setState({ accounts });
      return still;
    }
    const next = defaultOf(accounts);
    this.set(next?.userId ?? null, accounts, next ? { kind: 'fell-back', account: next } : null);
    return next;
  }

  dismissNotice(): void {
    this.store.setState({ notice: null });
  }

  /**
   * Hears the device's other tabs: a sign-out of this tab's account moves it
   * to another (or to nobody), and any sign-out refreshes the list. Returns
   * the way to stop listening.
   */
  listen(onSignedOutEverywhere: () => void): () => void {
    const channel = this.openChannel(DEVICE_ACCOUNTS_CHANNEL);
    if (!channel) return () => {};
    this.channel = channel;
    channel.onmessage = (event) => {
      const message = event.data;
      if (message.type === 'signed-out-all') {
        this.set(null, [], null);
        onSignedOutEverywhere();
        return;
      }
      if (message.userId !== this.store.getState().accountId) {
        void this.refresh().catch(() => {});
        return;
      }
      void this.recover().then(
        (next) => next || onSignedOutEverywhere(),
        () => {},
      );
    };
    return () => {
      channel.close();
      if (this.channel === channel) this.channel = null;
    };
  }

  /** No session on the device answers 401: that is nobody, not a failure. */
  private async listOrNobody(): Promise<DeviceAccount[]> {
    try {
      return await this.repository.list();
    } catch (error) {
      if ((error as { status?: unknown }).status === 401) return [];
      throw error;
    }
  }

  private set(
    accountId: string | null,
    accounts: DeviceAccount[],
    notice: AccountNotice | null,
  ): void {
    const previous = this.store.getState().accountId;
    if (accountId) {
      writeIfPossible(tabStorage, TAB_ACCOUNT_KEY, accountId);
      writeIfPossible(deviceStorage, DEVICE_LAST_ACCOUNT_KEY, accountId);
    } else {
      tabStorage.removeItem(TAB_ACCOUNT_KEY);
    }
    if (previous && accountId && previous !== accountId) {
      // The tab's events belong to another account from here; the session
      // restore that follows a switch identifies it. A sign-out's reset is
      // the auth service's, after its event.
      this.analytics.reset();
      this.errors.setUser(null);
    }
    this.store.setState({ accountId, accounts, notice: notice ?? this.store.getState().notice });
  }
}
