import type { ListPage, ListPageRequest } from '../../config/list-page';

/** A sign-in session as an administrator sees it: never its token, which would be the session itself. */
export interface AccountSession {
  id: string;
  userId: string;
  expiresAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

/** Reads Better Auth's `session` table; every write to it goes through `AdminAuthPort`. */
export interface AccountSessionRepositoryPort {
  /**
   * One page of an account's live sessions, newest sign-in first, and how many
   * there are in all. Whether the caller may read them is asked first
   * (`AdminAuthPort.assertMayListSessions`).
   */
  findLivePage(userId: string, page: ListPageRequest): Promise<ListPage<AccountSession>>;
}
