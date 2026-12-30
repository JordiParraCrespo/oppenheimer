import type { GmailWatchFailure, GmailWatchState } from '@oppenheimer/shared/schemas/mail';

/**
 * How the minute's poll last read an account for the routines waiting on its
 * mail: health apart from what any routine did, nothing of the mail itself.
 */
export interface GmailWatch {
  state: GmailWatchState;
  checkedAt: Date | null;
  failedAt: Date | null;
  failure: GmailWatchFailure | null;
  historyResetAt: Date | null;
}

const UNCHECKED: GmailWatch = {
  state: 'unchecked',
  checkedAt: null,
  failedAt: null,
  failure: null,
  historyResetAt: null,
};

/**
 * One of the reader's own Gmail accounts, connected for their bots. Never its
 * token.
 */
export class GmailConnectionEntity {
  constructor(
    public readonly id: string,
    public readonly accountEmail: string,
    /** What the reader and their bots call it: "Personal", "Work". */
    public readonly label: string,
    public readonly status: 'active' | 'revoked',
    public readonly connectedAt: string,
    public readonly watch: GmailWatch = UNCHECKED,
    /** When Google's refusal of its access was found; null while it works. */
    public readonly disconnectedAt: Date | null = null,
  ) {}

  /** Google dropped the grant: bots cannot reach it until it is reconnected. */
  get needsReconnect(): boolean {
    return this.status === 'revoked';
  }
}
