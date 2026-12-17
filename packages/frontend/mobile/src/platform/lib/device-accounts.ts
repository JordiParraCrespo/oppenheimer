import { DEVICE_ACCOUNTS_MAX } from '@oppenheimer/shared';
import * as SecureStore from 'expo-secure-store';

/** What the Better Auth Expo plugin is handed as its `storage`. */
export interface SessionStorage {
  getItem(name: string): string | null;
  setItem(name: string, value: string): void;
}

/** The secure store as the accounts read and write it; a test hands in a map. */
export interface SecureKeyStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  deleteItemAsync(key: string): Promise<void>;
}

/** One account signed in on this phone, as the switcher draws it. */
export interface DeviceAccount {
  /** Where its cookie lives in the secure store; `''` is the keys the app used before accounts. */
  slot: string;
  userId: string;
  name: string;
  email: string;
  image: string | null;
  /** The workspace its session acts in (Better Auth's `activeOrganizationId`). */
  workspaceId: string | null;
  /** Its session ended (expired, or revoked elsewhere): listed to be signed in again, never used. */
  expired: boolean;
}

export interface DeviceAccountsSnapshot {
  /** The slot every request reads its cookie from. */
  active: string;
  /** The active slot's account, `null` while it has none yet (adding one, or signed out). */
  current: DeviceAccount | null;
  /** In the order they were added on this phone. */
  accounts: readonly DeviceAccount[];
}

interface Index {
  v: 1;
  active: string;
  accounts: DeviceAccount[];
}

/** The parts of a Better Auth `get-session` answer an account is drawn from. */
interface SessionData {
  user: { id: string; name?: string | null; email?: string | null; image?: string | null };
  session?: { activeOrganizationId?: string | null } | null;
}

/** The two keys the Expo plugin keeps a session under, after its `<prefix>_`. */
const SESSION_KEYS = ['cookie', 'session_data'] as const;
/** More chunks than any cookie is split into (the plugin writes ~1800 characters each). */
const MAX_CHUNKS = 64;
const MULTI_COOKIE = /_multi-/i;

/**
 * The accounts signed in on this phone, Gmail's way: each keeps its own
 * session cookie under keys of its own in the secure store, and one of them
 * is active for the whole app.
 *
 * The Better Auth Expo plugin keeps one cookie jar under `<prefix>_cookie`
 * and its session cache under `<prefix>_session_data`. `storage` is what the
 * plugin is given: it reads and writes those names under the active
 * account's keys, so the plugin, `getCookie()`, the REST client and the live
 * streams all carry the active account's cookie and no other. The account the
 * app had before there were several keeps the plugin's own keys (slot `''`),
 * so an update signs nobody out.
 *
 * Only the main session cookie is kept: `multiSession`'s per-account cookie,
 * which a sign-in also sets, is dropped, because the phone never sends two
 * accounts' cookies on one request. The server needs no account header from
 * the app; the one cookie it gets is the account.
 *
 * Which account a slot holds is learned from the session itself
 * ({@link DeviceAccounts.settle}, after every `get-session`), so a sign-in, a
 * social round-trip and a sign-up all land the same way.
 */
export class DeviceAccounts {
  private index: Index | null = null;
  private snapshotCache: DeviceAccountsSnapshot | null = null;
  private readonly listeners = new Set<() => void>();

  /** The Expo plugin's storage, bound to whichever account is active when it reads or writes. */
  readonly storage: SessionStorage = {
    getItem: (name) => this.store.getItem(this.keyOf(this.read().active, name)),
    setItem: (name, value) => this.write(this.read().active, name, value),
  };

  constructor(
    private readonly store: SecureKeyStore,
    private readonly prefix: string,
  ) {}

  /** The plugin's storage bound to one account, to sign it out without making it active. */
  storageFor(slot: string): SessionStorage {
    return {
      getItem: (name) => this.store.getItem(this.keyOf(slot, name)),
      setItem: (name, value) => this.write(slot, name, value),
    };
  }

  snapshot = (): DeviceAccountsSnapshot => {
    if (this.snapshotCache) return this.snapshotCache;
    const { active, accounts } = this.read();
    this.snapshotCache = {
      active,
      current: accounts.find((account) => account.slot === active) ?? null,
      accounts,
    };
    return this.snapshotCache;
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Whether another account fits on this phone (five at most, as on the web). */
  canAdd(): boolean {
    return this.read().accounts.length < DEVICE_ACCOUNTS_MAX;
  }

  /**
   * Record whose session the active slot holds, from a `get-session` answer.
   * A session names its account (and replaces another slot that held the same
   * one: the same identity signed in twice is one account); `null`, which only
   * a settled answer of "no session" is, marks the account as signed out
   * elsewhere. A slot that held nobody stays empty.
   *
   * `slot` is the one the read was sent from, taken when it started: an answer
   * that lands after a switch records the account it was asked as, never the
   * one active now, and nothing for a slot the phone has since forgotten.
   */
  settle(data: unknown, slot: string = this.read().active): void {
    const index = this.read();
    if (slot !== index.active && !index.accounts.some((account) => account.slot === slot)) return;
    const held = index.accounts.find((account) => account.slot === slot);
    if (data === null) {
      if (!held || held.expired) return;
      this.save({
        ...index,
        accounts: index.accounts.map((a) => (a === held ? { ...a, expired: true } : a)),
      });
      return;
    }
    const session = sessionDataOf(data);
    if (!session) return;
    const account: DeviceAccount = {
      slot,
      userId: session.user.id,
      name: session.user.name ?? '',
      email: session.user.email ?? '',
      image: session.user.image ?? null,
      workspaceId: session.session?.activeOrganizationId ?? null,
      expired: false,
    };
    if (held && sameAccount(held, account)) return;
    const replaced = index.accounts.filter(
      (other) => other.slot !== slot && other.userId === account.userId,
    );
    for (const other of replaced) this.deleteSlot(other.slot);
    const kept = index.accounts.filter((other) => !replaced.includes(other));
    this.save({
      ...index,
      accounts: held
        ? kept.map((other) => (other.slot === slot ? account : other))
        : [...kept, account],
    });
  }

  /** Make an account on this phone the one every request acts as. */
  switchTo(slot: string): void {
    const index = this.read();
    if (slot === index.active || !index.accounts.some((account) => account.slot === slot)) return;
    this.leave(index);
    this.save({ ...index, active: slot });
  }

  /**
   * Follow the account the app acts as, named by its user: the kernel's
   * account store moves on a switch, a sign-out or a recovery, and the cookie
   * every request carries moves with it. Nothing for an account not on the
   * phone.
   */
  switchToUser(userId: string): void {
    const account = this.read().accounts.find((each) => each.userId === userId);
    if (account) this.switchTo(account.slot);
  }

  /**
   * Make a fresh, empty slot active, for the sign-in that adds an account:
   * the sign-in sends no cookie, so no other account's session is touched,
   * and what it sets lands in the new slot. `false` when the phone is full.
   */
  beginAdd(): boolean {
    const index = this.read();
    if (!index.accounts.some((account) => account.slot === index.active)) return true;
    if (!this.canAdd()) return false;
    this.save({ ...index, active: newSlot() });
    return true;
  }

  /**
   * Forget an account once its session is signed out: its keys, and its row.
   * When it was the active one, the next account still signed in takes over,
   * or, with none left, a fresh empty slot.
   */
  forget(slot: string): void {
    const index = this.read();
    this.deleteSlot(slot);
    const accounts = index.accounts.filter((account) => account.slot !== slot);
    if (slot !== index.active) {
      this.save({ ...index, accounts });
      return;
    }
    const next = accounts.find((account) => !account.expired) ?? accounts[0];
    this.save({ ...index, active: next?.slot ?? newSlot(), accounts });
  }

  private read(): Index {
    if (this.index) return this.index;
    this.index = parseIndex(this.store.getItem(this.indexKey())) ?? {
      v: 1,
      active: '',
      accounts: [],
    };
    return this.index;
  }

  private save(index: Index): void {
    this.index = index;
    this.snapshotCache = null;
    this.store.setItem(this.indexKey(), JSON.stringify(index));
    for (const listener of this.listeners) listener();
  }

  /** An active slot that never became an account (an abandoned add) is dropped on the way out. */
  private leave(index: Index): void {
    if (!index.accounts.some((account) => account.slot === index.active)) {
      this.deleteSlot(index.active);
    }
  }

  private write(slot: string, name: string, value: string): void {
    const key = this.keyOf(slot, name);
    this.store.setItem(
      key,
      key === this.keyOf(slot, `${this.prefix}_cookie`) ? withoutMulti(value) : value,
    );
  }

  private deleteSlot(slot: string): void {
    for (const name of SESSION_KEYS) {
      const key = this.keyOf(slot, `${this.prefix}_${name}`);
      const keys = [key];
      for (let chunk = 0; chunk < MAX_CHUNKS; chunk += 1) {
        if (this.store.getItem(`${key}.${chunk}`) === null) break;
        keys.push(`${key}.${chunk}`);
      }
      for (const each of keys) void this.store.deleteItemAsync(each).catch(() => {});
    }
  }

  /** A plugin key (`<prefix>_cookie`, its chunks `<prefix>_cookie.0…`) under one slot. */
  private keyOf(slot: string, name: string): string {
    if (!slot || !name.startsWith(`${this.prefix}_`)) return name;
    return `${this.prefix}-${slot}${name.slice(this.prefix.length)}`;
  }

  private indexKey(): string {
    return `${this.prefix}_accounts`;
  }
}

/** The phone's accounts, over the secure store, under the keys the app's auth client uses. */
export const deviceAccounts = new DeviceAccounts(SecureStore, 'oppenheimer');

function sessionDataOf(data: unknown): SessionData | null {
  if (!data || typeof data !== 'object') return null;
  const user = (data as { user?: unknown }).user;
  if (!user || typeof user !== 'object') return null;
  const id = (user as { id?: unknown }).id;
  return typeof id === 'string' && id ? (data as SessionData) : null;
}

function sameAccount(a: DeviceAccount, b: DeviceAccount): boolean {
  return (
    a.userId === b.userId &&
    a.name === b.name &&
    a.email === b.email &&
    a.image === b.image &&
    a.workspaceId === b.workspaceId &&
    a.expired === b.expired
  );
}

function parseIndex(raw: string | null): Index | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<Index>;
    if (parsed.v !== 1 || typeof parsed.active !== 'string' || !Array.isArray(parsed.accounts)) {
      return null;
    }
    return parsed as Index;
  } catch {
    return null;
  }
}

/**
 * The cookie jar the plugin writes (JSON, cookie name to `{ value, expires }`)
 * without `multiSession`'s per-account cookies. A value that is not a jar (a
 * chunk of one too long for a single key) is kept as written.
 */
function withoutMulti(value: string): string {
  if (!value.startsWith('{')) return value;
  try {
    const jar = JSON.parse(value) as Record<string, unknown>;
    const kept = Object.fromEntries(
      Object.entries(jar).filter(([name]) => !MULTI_COOKIE.test(name)),
    );
    return JSON.stringify(kept);
  } catch {
    return value;
  }
}

function newSlot(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
