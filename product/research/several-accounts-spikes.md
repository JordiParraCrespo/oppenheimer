# Several accounts on one device: the Wave 0 spikes

Read on 2026-12-17 for `../design/foundations/accounts.md` §12, row 0.1.
Each answer says where it comes from: **read** (the installed source, by
path under `node_modules/`), **documented** (a vendor's published page) or
**unverified** (neither; reported by others, or inferred).

## (a) Better Auth 1.6.25 `multiSession` with our session cache and hooks

Read: `better-auth/dist/plugins/multi-session/index.mjs`,
`better-auth/dist/db/internal-adapter.mjs`, `better-auth/dist/cookies/index.mjs`,
`better-call/dist/crypto.mjs`, against
`apps/api/src/auth/infrastructure/better-auth.config.ts`. The integration
tests of 0.2 run the same paths against Postgres and Redis.

1. **A multi cookie is named after its token and signed like the main one.**
   Its name is `<session cookie name>_multi-<token, lower-cased>` (so
   `__Secure-` carries over); its value is the token signed with the same
   HMAC as the main cookie (`signCookieValue`, over the value, not the
   name). A multi cookie's value can therefore be moved under the main
   cookie's name unchanged, which is what the selection middleware does.
   Its attributes are the session cookie's, `maxAge` included (seven days,
   `session.expiresIn`'s default).
2. **The plugin writes a multi cookie only for a session created while it
   is on.** Its after-hook acts when `ctx.context.newSession` is set and the
   response sets a cookie. A session from before the plugin has none, so a
   second sign-in would overwrite the main cookie and lose the first
   account. 0.2 adopts it: `GET /v1/auth/device-accounts` writes the missing
   multi cookie for the main session.
3. **`findSessions` does not fall back to Postgres; `findSession` does.**
   With a `secondaryStorage`, `findSessions(tokens)` reads Redis only and
   answers only the hits. `findSession(token)` reads Redis and, because
   `storeSessionInDatabase` is on and `preserveSessionInDatabase` off, falls
   back to Postgres on a miss. `list-device-sessions` and `revoke` use
   `findSessions`: on a Redis miss or outage (our store fails reads open to
   a miss) they would drop live accounts from the device. **0.2 never calls
   them**: the façade and the middleware read each token with `findSession`
   (at most six reads: the main cookie and five multi cookies).
4. **Same-user replacement goes through our delete hooks.** When the new
   session's user already has a multi cookie, the after-hook deletes the
   older session with `deleteSessions`, which runs `deleteManyWithHooks`, so
   `session.delete.before` evicts the Redis copy as for any revocation.
5. **The `session.create.before` hook is unaffected.** It sets the active
   organization from the user's own rows, per user, before the plugin's
   after-hook runs; a second account's session lands in its own workspace.
6. **The cap counts multi cookies.** With five multi cookies on the request
   a sixth sign-in is let through as the main cookie only (no multi cookie),
   and the account it displaced keeps its own. Nothing is lost; the sixth
   account is simply not kept as a multi cookie, which is why the console
   disables **Add another account** at five.
7. **Sign-out reaches every account.** The plugin's `/sign-out` after-hook
   expires every multi cookie and deletes their sessions, which is why
   **Log out** in the console has to go through the façade's sign-out of one
   account (`accounts.md` §4.1).
8. **Responses under another account.** Every Better Auth route that calls
   `setSessionCookie` (a `get-session` past `updateAge`, `update-user`, `update-session`,
   `change-password`) sets the main cookie. Acting as an account other than
   the main one, that would make it the device's default; 0.2's middleware
   moves such a `Set-Cookie` onto the account's multi cookie.

## (b) GitHub's account chooser through the social provider

Read: `@better-auth/core/dist/social-providers/github.mjs` passes
`options.prompt` to `createAuthorizationURL`, which sets `prompt=` on
`https://github.com/login/oauth/authorize`. The option is typed in
`oauth2/oauth-provider.d.mts` (`"select_account" | …`).

Documented: GitHub's "Authorizing OAuth apps" page
(docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps),
the `prompt` parameter: "Forces the account picker to appear if set to
`select_account`." So `prompt: 'select_account'` on the `github` provider,
as Google has it, is all it takes. Unverified here: the picker drawn by
GitHub (no GitHub OAuth app in this container).

## (c) Claude Code's macOS Keychain item under `CLAUDE_CONFIG_DIR`

Not run: this container is Linux.

Documented (code.claude.com/docs/en/iam, "Credential management"):

- "On macOS, credentials are stored in the encrypted macOS Keychain."
- "If you've set the `CLAUDE_CONFIG_DIR` environment variable, Claude Code
  keeps the `.credentials.json` file under that directory instead,
  including the file the macOS fallback writes, and keys the macOS
  Keychain entry to that directory too."
- On Linux, and on macOS when the Keychain refuses the write (a locked
  Keychain over SSH), the login is `~/.claude/.credentials.json`, mode
  0600, under `CLAUDE_CONFIG_DIR` when set.

Unverified (anthropics/claude-code issue #92252, closed as stale): the item
is named `Claude Code-credentials-<hash of the directory>`, and the
variable's presence, not its value, selects the keyed item, so
`CLAUDE_CONFIG_DIR=$HOME/.claude` reads a different item than leaving it
unset.

**Answer for layer D:** each account's `CLAUDE_CONFIG_DIR` gets a Keychain
item of its own on macOS, so accounts after the first need no file
credential. Two consequences for D: the account that keeps the system
homes (`accounts.md`, open question 2) must run with `CLAUDE_CONFIG_DIR`
**unset**, not set to `~/.claude`, or its existing login is not found; and
D's live check on a Mac (two accounts, two logins, `claude auth status` in
each) is what confirms the item names, since only an issue states them.
