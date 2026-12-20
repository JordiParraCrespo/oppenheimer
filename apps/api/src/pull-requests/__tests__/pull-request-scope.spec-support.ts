import type { PullRequestScope } from '../domain/pull-request-merge.policy';

/**
 * Whose a pull request is, case by case: `scopeOf` decides it for a pull
 * request read live, and its SQL rendering (`scopeSql`) for the stored queue's
 * pages and counts. The unit spec holds `scopeOf` to these and the
 * integration spec holds the SQL on Postgres to the same ones, so the two
 * halves of the rule cannot drift apart. Add a case here, never to one side.
 */
export interface ScopeCase {
  name: string;
  viewer: string | null;
  pull: { authorLogin: string; headRef: string; requestedReviewers: string[] };
  scope: PullRequestScope;
}

const someone = { authorLogin: 'bo', headRef: 'feature/keys', requestedReviewers: [] };

export const SCOPE_CASES: ScopeCase[] = [
  { name: 'no login, a person’s branch', viewer: null, pull: someone, scope: 'watching' },
  {
    name: 'no login, a session’s branch',
    viewer: null,
    pull: { ...someone, headRef: 'oppenheimer/tidy-auth' },
    scope: 'mine',
  },
  {
    name: 'no login, yours by author and review in all but name',
    viewer: null,
    pull: { ...someone, authorLogin: 'ana', requestedReviewers: ['ana'] },
    scope: 'watching',
  },
  {
    name: 'a session’s branch opened by someone else',
    viewer: 'ana',
    pull: { ...someone, headRef: 'oppenheimer/keychain' },
    scope: 'mine',
  },
  {
    name: 'the session prefix not at the start',
    viewer: 'ana',
    pull: { ...someone, headRef: 'feature/oppenheimer/keychain' },
    scope: 'watching',
  },
  {
    name: 'the session prefix in another case, which git tells apart',
    viewer: 'ana',
    pull: { ...someone, headRef: 'Oppenheimer/keychain' },
    scope: 'watching',
  },
  {
    name: 'the session prefix without its slash',
    viewer: 'ana',
    pull: { ...someone, headRef: 'oppenheimer' },
    scope: 'watching',
  },
  { name: 'you opened it', viewer: 'ana', pull: { ...someone, authorLogin: 'ana' }, scope: 'mine' },
  {
    name: 'you were asked to review it',
    viewer: 'ana',
    pull: { ...someone, requestedReviewers: ['bo', 'ana'] },
    scope: 'requested',
  },
  {
    name: 'you opened it and were asked to review it',
    viewer: 'ana',
    pull: { ...someone, authorLogin: 'ana', requestedReviewers: ['ana'] },
    scope: 'mine',
  },
  {
    name: 'neither yours nor asked of you',
    viewer: 'ana',
    pull: { ...someone, requestedReviewers: ['cy'] },
    scope: 'watching',
  },
  {
    name: 'your login as author in another case, which GitHub does not tell apart',
    viewer: 'Ana',
    pull: { ...someone, authorLogin: 'ana' },
    scope: 'mine',
  },
  {
    name: 'your login as reviewer in another case',
    viewer: 'ana',
    pull: { ...someone, requestedReviewers: ['ANA'] },
    scope: 'requested',
  },
  {
    name: 'a login that only starts like yours',
    viewer: 'ana',
    pull: { ...someone, authorLogin: 'anabel', requestedReviewers: ['an'] },
    scope: 'watching',
  },
];
