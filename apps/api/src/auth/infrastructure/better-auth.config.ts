import '@oppenheimer/env/load';
import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { organizationSharedOptions, userAdditionalFields } from '@oppenheimer/auth';
// allow(clock-not-injected): Better Auth is configured at module scope, where no Clock is injected
import { Duration, loggedError, systemClock } from '@oppenheimer/backend-core';
import {
  DEFAULT_OAUTH_SCOPES,
  DEVICE_ACCOUNTS_MAX,
  type OrganizationId,
  PASSWORD_MIN_LENGTH,
  PLATFORM_ADMIN_ROLES,
  PLATFORM_ROLES,
  SCOPES,
} from '@oppenheimer/shared';
import { recordOf } from '@oppenheimer/shared/json';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { admin, bearer, mcp, multiSession, organization } from 'better-auth/plugins';
import { adminAc, defaultAc, defaultStatements, userAc } from 'better-auth/plugins/admin/access';
import { Pool } from 'pg';
import { superadminIdsFromEnv } from '../../config/admin.config';
import { databaseConfigFromEnv, poolOptions } from '../../config/database.config';
import { emailConfigFromEnv, emailDeliveryIsConfigured } from '../../config/email.config';
import { CompletePasswordResetCommand } from '../commands/complete-password-reset/complete-password-reset.command';
import { CompleteSignUpCommand } from '../commands/complete-sign-up/complete-sign-up.command';
import { RotateDelegatedSessionsCommand } from '../commands/rotate-delegated-sessions/rotate-delegated-sessions.command';
import { standingChangeOf } from './admin-ban-hook.util';
import { authIpAddressOptions } from './auth-client-ip.util';
import { dispatchFromAuthHook, dispatchFromAuthHookOrFail } from './auth-command-bus.util';
import { authFaultLog } from './auth-log.util';
import { authRateLimit } from './auth-rate-limit.util';
import { organizationIdOf, splitName, userIdOf } from './better-auth.util';
import { betterAuthSecondaryStorage, sessionStore } from './better-auth-secondary-storage.adapter';
import { refuseBlankName } from './blank-name-gate.util';
import {
  CLOSED_ADMIN_PATHS,
  CLOSED_MULTI_SESSION_PATHS,
  CLOSED_ORGANIZATION_PATHS,
} from './closed-auth-paths.util';
import { desktopSignIn } from './desktop-sign-in.util';
import { emailQueue, enqueueEmailBestEffort } from './email-queue.util';
import { buildInvitationUrl } from './invitation-url.util';
import { mobileAppAuth } from './mobile-app-auth.util';
import { grantOwnerLookups, grantStepOf, refuseUngrantable } from './oauth-grant-gate.util';
import { deleteOrganizationWhole } from './organization-delete-hook.util';
import { sessionDeleteHooks } from './session-delete-hook.util';
import { protectSuperadmins } from './superadmin-guard.util';

/**
 * Access-control roles for the admin plugin, derived from Better Auth's own
 * so a permission it adds reaches them. Every name listed in `adminRoles` must
 * be defined here; `user` reuses the built-in role. The two local decisions:
 *
 * - `superadmin` holds every admin statement, `impersonate-admins` included.
 * - `admin` is Better Auth's `adminAc` without `set-role`. With it an `admin`
 *   could make itself `superadmin` (`/admin/set-role`, or a `role` on
 *   create-user or update-user, which Better Auth checks against the same
 *   permission), and so gain every right kept from it. Who holds which
 *   platform role is the `superadmin`'s call alone. Nor may it act on a
 *   `superadmin`'s account, which would come to the same (`protectSuperadmins`).
 */
const superadminAc = defaultAc.newRole(defaultStatements);
const adminRoleAc = defaultAc.newRole({
  ...adminAc.statements,
  user: adminAc.statements.user.filter((permission) => permission !== 'set-role'),
});

/** OIDC's standard scopes plus this deployment's own permission catalog. */
const OAUTH_SCOPES_SUPPORTED = ['openid', 'profile', 'email', 'offline_access', ...SCOPES];

const frontendUrl = process.env.FRONTEND_URL ?? 'http://localhost:3000';
// The phone app's deep-link scheme, trusted only when this deployment names it
// (`mobileAppAuth` says why there is no default).
const mobileApp = mobileAppAuth({ MOBILE_SCHEME: process.env.MOBILE_SCHEME });

// Parsed by the same schema as TypeORM's `database` config. Better Auth owns
// its own pool rather than TypeORM's, and two pools that disagreed about the
// credentials would leave half the API unable to reach the database. Its size
// is `DB_AUTH_POOL_MAX`; the timeouts are the same as the API pool's.
const database = databaseConfigFromEnv();
const pool = new Pool({
  host: database.host,
  port: database.port,
  user: database.username,
  password: database.password,
  database: database.database,
  ...poolOptions(database, 'api-auth'),
});

// `pg` emits `error` on the pool when an *idle* client's connection drops — a
// database restart, a failover, an `idle_session_timeout`. Without a listener
// Node treats that as an uncaught exception and takes the process down, even
// though the pool recovers on its own by discarding the client.
pool.on('error', (error: Error) => {
  new Logger('BetterAuth').warn(authFaultLog('Idle database client dropped', loggedError(error)));
});

// The `email_delivery` capability, read the way `resolveCapabilities` reads
// it: the same predicate over the same parsed `email` section. Without
// delivery no address can be verified, so the grant gate does not wait for one.
const emailDelivery = emailDeliveryIsConfigured(emailConfigFromEnv());

const googleConfigured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
const githubConfigured = Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET);

const adminUserIds = superadminIdsFromEnv();

const sessionDeletion = sessionDeleteHooks({
  tokensOf: async (userId) =>
    (
      await pool.query<{ token: string }>(`SELECT "token" FROM "session" WHERE "userId" = $1`, [
        userId,
      ])
    ).rows.map((row) => row.token),
  evict: (token) => sessionStore.delete(token),
});

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL ?? 'http://localhost:3001',
  basePath: '/api/auth',
  // Better Auth's organization writes, closed to HTTP clients: the façade is
  // the one door, so the roster never changes without the application role
  // that goes with it (`closed-auth-paths.util.ts`). `multiSession`'s routes
  // too: they hand session tokens to the page, and the device's accounts are
  // the auth façade's (`/v1/auth/device-accounts`). And the admin plugin's
  // account delete. `auth.api.*` is unaffected.
  disabledPaths: [
    ...CLOSED_ORGANIZATION_PATHS,
    ...CLOSED_MULTI_SESSION_PATHS,
    ...CLOSED_ADMIN_PATHS,
  ],
  secret: process.env.BETTER_AUTH_SECRET,
  database: pool,
  // Sessions are cached in Redis in front of the `session` table, so an
  // authenticated request costs one Redis GET rather than a session-and-user
  // query on this pool. Postgres stays the record (`storeSessionInDatabase`
  // below): the session list, the sign-in hook and the foreign keys read it,
  // and a Redis miss or outage falls back to it. Writes the app makes to a user
  // or session row outside Better Auth go through `SESSION_CACHE`.
  //
  // `session.cookieCache` is deliberately not enabled: a signed cookie cannot
  // be revoked, so a ban, a deletion or "sign out other devices" would wait out
  // its `maxAge`.
  secondaryStorage: betterAuthSecondaryStorage,
  trustedOrigins: [frontendUrl, ...mobileApp.trustedOrigins],
  // Brute-force protection on the auth surface, on everywhere but under test.
  rateLimit: authRateLimit({
    AUTH_RATE_LIMIT_ENABLED: process.env.AUTH_RATE_LIMIT_ENABLED,
    NODE_ENV: process.env.NODE_ENV,
  }),
  advanced: {
    // The client address the rate limit and the session rows record: one
    // header the API writes from `req.ip`, which honours `TRUST_PROXY`, and
    // never `X-Forwarded-For` as the client sent it (`auth-client-ip.util.ts`).
    ipAddress: authIpAddressOptions,
    // Generate UUIDs so the ids stay compatible with the existing
    // `ParseUUIDPipe` validation on the `/users/:id` routes.
    database: {
      generateId: () => randomUUID(),
    },
  },
  session: {
    storeSessionInDatabase: true,
    preserveSessionInDatabase: false,
    /**
     * Two columns on Better Auth's `session` table that say a row is not a
     * device. `DelegatedSessionAdapter` mints bridge sessions for API tokens
     * and OAuth clients, and the "Active sessions" lists read `delegated` to
     * leave them out. It is a persisted fact rather than the `userAgent` prefix
     * they also carry: a client chooses its user agent, and a browser sending
     * `oppenheimer-api-token/...` would otherwise hide itself from the screen
     * that exists to expose it. `delegatedCredentialId` lets a remint delete
     * the row it supersedes.
     */
    additionalFields: {
      delegated: {
        type: 'boolean',
        required: false,
        defaultValue: false,
        // Written by the server alone (`internalAdapter.createSession`): an
        // `input` field is one `POST /update-session` can set, and a session
        // that set it would hide from the list that exists to expose it.
        input: false,
        // Nothing outside the API has any use for it, and a session payload is
        // something clients hold on to.
        returned: false,
      },
      delegatedCredentialId: {
        type: 'string',
        required: false,
        input: false,
        returned: false,
      },
    },
  },
  // Verification records stay in Postgres, where `InitialSchema` indexes
  // them; the session store does not cache them either.
  verification: { storeInDatabase: true },
  emailAndPassword: {
    enabled: true,
    // The same minimum the shared schemas hold the forms to. Better Auth
    // defaults to eight, so without this the rule would live only in the
    // client: anything posting straight at /api/auth could still set a
    // shorter password than the screen it bypassed would accept.
    minPasswordLength: PASSWORD_MIN_LENGTH,
    // Verification emails are sent on sign-up, but users can still sign in
    // immediately (set to `true` to hard-block unverified sign-ins).
    requireEmailVerification: false,
    // A reset is what someone does when they believe another person has their
    // account — a shared browser they forgot to sign out of, a stolen cookie.
    // Rotating the credential while leaving those sessions alive would defeat
    // the point, so every session is dropped and the user signs in again with
    // the new password (the web flow already lands on /login on success).
    // `changePassword` offers the same thing through `revokeOtherSessions`.
    revokeSessionsOnPasswordReset: true,
    // Sessions are not all a reset has to take back: API tokens, OAuth (MCP)
    // grants and unexchanged authorization codes outlive them, and the reset
    // is how a real owner recovers an address someone registered first. The
    // command writes the account's credential cutoff and deletes those in one
    // transaction; through the outbox, it then unpairs the hosts and revokes
    // the webhook URLs issued before the email was verified (only a
    // deployment without email delivery issues those, `mayIssueCredential`).
    // What it does not take back: hosts and webhook URLs issued to a verified
    // address, and an OAuth exchange already past the grant gate at the
    // instant of the reset (milliseconds).
    //
    // Unlike every other hook this one fails the request: a reset answered 200
    // with no cutoff written would tell the owner the account is theirs while
    // every token stays alive. Better Auth awaits it after it has stored the
    // new password and spent the link, and before it deletes the sessions
    // (better-auth/dist/api/routes/password.mjs), so a failure leaves the new
    // password in place and the sessions alive, and the owner asks for a new
    // link. That retry is safe: the command is idempotent, and the second
    // reset's success is what deletes the sessions.
    onPasswordReset: async ({ user }) => {
      const userId = userIdOf(user.id);
      try {
        await dispatchFromAuthHookOrFail(
          // allow(clock-not-injected): Better Auth is configured at module scope, where no Clock is injected
          new CompletePasswordResetCommand({ userId, resetAt: new Date() }),
          {
            description: 'revoke the credentials of an account whose password was reset',
            userId,
          },
        );
      } catch {
        // Logged with its stack by the dispatch; an `APIError` keeps Better
        // Auth from dumping it again and answers a body the client can read.
        // allow(lost-cause): `dispatchFromAuthHookOrFail` has logged it, and an APIError's cause would sit in its answer's body
        throw new APIError('INTERNAL_SERVER_ERROR', {
          message:
            'The password was changed, but the credentials issued before it could not be revoked. Request a new reset link and reset it again.',
        });
      }
    },
    sendResetPassword: async ({ user, url }) => {
      await emailQueue.add('password-reset', {
        to: user.email,
        userId: user.id,
        url,
      });
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      await emailQueue.add('email-verification', {
        to: user.email,
        userId: user.id,
        url,
      });
    },
  },
  socialProviders: {
    ...(googleConfigured && {
      google: {
        clientId: process.env.GOOGLE_CLIENT_ID as string,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET as string,
        mapProfileToUser: (profile) => splitName(profile.name),
        // Without it Google signs in with whichever account the browser last
        // used, and someone with two Google accounts on a phone cannot pick.
        prompt: 'select_account',
        // Signing in and signing up are two different intents, so a provider
        // identity nobody here has seen before is *refused* rather than
        // quietly turned into an account. Better Auth ends the round-trip at
        // the caller's `errorCallbackURL` with `?error=signup_disabled`, which
        // the login screens turn into "go and register". Only the register
        // screen and the desktop app's page pass `requestSignUp`, which is what
        // lets the same button create the account a moment later.
        disableImplicitSignUp: true,
      },
    }),
    ...(githubConfigured && {
      github: {
        clientId: process.env.GITHUB_CLIENT_ID as string,
        clientSecret: process.env.GITHUB_CLIENT_SECRET as string,
        mapProfileToUser: (profile) => splitName(profile.name),
        // As Google's: adding a second account would otherwise sign the
        // browser's GitHub account in again without asking which.
        prompt: 'select_account',
        // Same policy as Google above: one door for signing in, another for
        // signing up. A provider that could still mint accounts from the login
        // screen would make the rule depend on which button was pressed.
        disableImplicitSignUp: true,
      },
    }),
  },
  account: {
    // The Google and GitHub tokens a social sign-in stores on `account` are
    // encrypted with BETTER_AUTH_SECRET, so a database dump holds no working
    // provider credential. Nothing in the API reads those columns; only Better
    // Auth does (`getAccessToken`, `refreshToken`), and it decrypts. Rows
    // written before this stay plain text and keep working (Better Auth reads
    // a value that does not look encrypted as it is) until the next sign-in
    // rewrites them. Rotating the secret makes stored provider tokens
    // unreadable until the person signs in with the provider again.
    encryptOAuthTokens: true,
    accountLinking: {
      // Someone who registered with a password and later presses "Continue
      // with Google" on the same address is the same person, so the Google
      // identity is attached to the account they already have. Without this
      // they hit `account_not_linked` on every social sign-in and the only way
      // back in is the password they may have come here to stop using.
      enabled: true,
      // Deliberately empty, and not the list of providers we ship. A "trusted"
      // provider is linked *without* checking whether the provider itself
      // verified the address — and an unverified address is exactly the one
      // somebody else can claim. Google and GitHub both report
      // `email_verified`, so leaving them untrusted costs nothing and keeps
      // that check in force.
      trustedProviders: [],
      // The other half of that check, on our side of the link: the existing
      // account must have proven the address too. Sign-up here does not
      // require verification (`requireEmailVerification: false` above), so
      // without this anyone could register a password account on an address
      // they do not own and be handed the real owner's account the moment that
      // person signs in with Google. Unverified accounts get
      // `account_not_linked` instead, which the login screen turns into "sign
      // in with your password" — a dead end only for the attacker.
      requireLocalEmailVerified: true,
    },
  },
  user: {
    // Declared in @oppenheimer/auth so the web client's `inferAdditionalFields`
    // consumes the same schema and cannot drift from the server.
    additionalFields: userAdditionalFields,
    // Settings → Profile's Change. With no `sendChangeEmailConfirmation` and
    // no `updateEmailWithoutVerification`, Better Auth takes one path for
    // every account: the verification email goes to the *new* address, and
    // the account moves only when that link is followed. An unverified
    // address never becomes the sign-in address, which is what
    // `requireLocalEmailVerified` above relies on.
    changeEmail: { enabled: true },
  },
  hooks: {
    // An OAuth (MCP) grant is approved or exchanged only for an account that
    // has proven its address, where the deployment delivers email
    // (`mayIssueCredential`, `oauth-grant-gate.util.ts`),
    // and a code or refresh token is never exchanged when its sign-in predates
    // the account's last password reset (`credential_cutoff`). Reads only: the
    // session, the code or refresh token, the user row and the cutoff, fresh
    // rather than from the session cache. A blank name is refused first
    // (`blank-name-gate.util.ts`).
    before: createAuthMiddleware(async (ctx) => {
      refuseBlankName(ctx.path, ctx.body);
      const step = grantStepOf(ctx.path, ctx.body);
      if (!step) return;
      await refuseUngrantable(step, grantOwnerLookups(ctx, pool), { emailDelivery });
    }),
    // See `RotateDelegatedSessionsCommand`. Awaited by Better Auth, and
    // best-effort like every dispatch from a hook.
    after: createAuthMiddleware(async (ctx) => {
      const userId = standingChangeOf({
        path: ctx.path,
        body: ctx.body,
        returned: ctx.context.returned,
      });
      if (!userId) return;
      await dispatchFromAuthHook(new RotateDelegatedSessionsCommand({ userId }), {
        description: 'rotate the delegated sessions of an account banned or unbanned',
        userId,
      });
    }),
  },
  databaseHooks: {
    user: {
      create: {
        after: async (user) => {
          const userId = userIdOf(user.id);
          await enqueueEmailBestEffort('welcome', {
            to: user.email,
            userId,
            name: user.name,
          });
          // Names no module that fulfils sign-up; see `auth-command-bus.util.ts`
          // for why that seam exists and why the dispatch is best-effort.
          await dispatchFromAuthHook(
            new CompleteSignUpCommand({
              userId,
              email: user.email,
              name: user.name,
            }),
            { description: 'complete sign-up for a new account', userId },
          );
        },
      },
    },
    session: {
      create: {
        // Set the user's active organization (and its default workspace) on the
        // session so org-scoped requests work immediately after sign-in without
        // an explicit `setActive` round-trip. An account that belongs to no
        // organization yet leaves both null, and the web app sends it to
        // onboarding rather than to a dashboard it cannot read.
        before: async (session) => {
          try {
            const { rows } = await pool.query<{
              organizationId: OrganizationId;
              teamId: string | null;
            }>(
              // Which organization a returning user lands in: the one they last
              // had open, then the most recently joined. Not the oldest: that is
              // an invitee's personal workspace, provisioned seconds before the
              // acceptance and without the invitation's org-scoped role, so the
              // dashboard would answer 403. An explicit sign-out deletes the
              // session row that remembers, hence the fallback.
              //
              // A session minted for a pinned credential names its organization
              // already, and that one is kept. What its person
              // had open is read from their own sessions alone.
              //
              // The workspace is one the user belongs to, falling back to the
              // organization's default, so the session never points at a team
              // they are not in.
              `SELECT m."organizationId",
                      COALESCE(mine."id", fallback."id") AS "teamId"
                 FROM "member" m
                 LEFT JOIN LATERAL (
                   SELECT t."id"
                     FROM "team" t
                     JOIN "teamMember" tm ON tm."teamId" = t."id" AND tm."userId" = $1
                    WHERE t."organizationId" = m."organizationId"
                    ORDER BY t."createdAt" ASC
                    LIMIT 1
                 ) mine ON true
                 LEFT JOIN LATERAL (
                   SELECT t."id"
                     FROM "team" t
                    WHERE t."organizationId" = m."organizationId"
                    ORDER BY t."createdAt" ASC
                    LIMIT 1
                 ) fallback ON true
                WHERE m."userId" = $1
                  AND ($2::uuid IS NULL OR m."organizationId" = $2)
                ORDER BY COALESCE(
                           m."organizationId" = (
                             SELECT s."activeOrganizationId"
                               FROM "session" s
                              WHERE s."userId" = $1
                                AND s."delegated" = false
                                AND s."activeOrganizationId" IS NOT NULL
                              ORDER BY s."updatedAt" DESC
                              LIMIT 1
                           ),
                           false
                         ) DESC,
                         m."createdAt" DESC
                LIMIT 1`,
              [session.userId, recordOf(session).activeOrganizationId ?? null],
            );
            const active = rows[0];
            if (!active) return;
            return {
              data: {
                ...session,
                activeOrganizationId: active.organizationId,
                activeTeamId: active.teamId ?? undefined,
              },
            };
          } catch {
            // Any failure leaves the session as-is: sign-in never fails over
            // which organization it lands in.
            return;
          }
        },
      },
      delete: {
        // Every session row Better Auth deletes — one revocation, a bulk
        // sign-out, a ban, a password reset — takes its cached copy with it
        // (`sessionDeleteHooks`). A failure here aborts the delete, so a
        // revocation that cannot reach Redis fails loudly instead of
        // succeeding in Postgres alone.
        before: (session) =>
          sessionDeletion.before({ token: session.token, userId: userIdOf(session.userId) }),
        after: async (session) => sessionDeletion.after({ userId: userIdOf(session.userId) }),
      },
    },
  },
  plugins: [
    ...mobileApp.plugins,
    // The desktop app's Google and GitHub sign-in, finished in the browser.
    desktopSignIn({ clock: systemClock }),
    protectSuperadmins(
      admin({
        // Users whose `role` is one of these can call the admin plugin endpoints
        // (list/ban/impersonate/...; set-role is a superadmin's alone). CASL
        // still governs the app's own REST routes; this only gates
        // `/api/auth/admin/*`.
        roles: {
          [PLATFORM_ROLES.SUPERADMIN]: superadminAc,
          [PLATFORM_ROLES.ADMIN]: adminRoleAc,
          [PLATFORM_ROLES.USER]: userAc,
        },
        adminRoles: [...PLATFORM_ADMIN_ROLES],
        defaultRole: PLATFORM_ROLES.USER,
        adminUserIds,
        // Impersonation sessions last 1 hour by default; make it explicit.
        impersonationSessionDuration: Duration.hours(1).toSeconds(),
      }),
      { pool, breakGlassIds: adminUserIds },
    ),
    organization({
      allowUserToCreateOrganization: true,
      creatorRole: 'owner',
      membershipLimit: 100,
      invitationExpiresIn: Duration.days(2).toSeconds(),
      // An invitee proves they own the address before accepting. The link
      // alone does not prove it: sign-up needs no verified email, and
      // `list-user-invitations` (and the façade's list of my invitations)
      // hands every invitation id for an address to whoever registered it
      // first. So a fresh invitee verifies, then accepts; the verification
      // email goes out on sign-up and signs them in.
      requireEmailVerificationOnInvitation: true,
      // "Workspaces" are modelled on Better Auth teams. The `enabled` flag is
      // shared with the clients via @oppenheimer/auth so both sides must agree.
      teams: {
        ...organizationSharedOptions.teams,
        // The default workspace is created by the create-organization handler,
        // alongside the role that opens the organization, so organizations can
        // be created here without forcing a default team.
        allowRemovingAllTeams: false,
      },
      organizationHooks: {
        beforeDeleteOrganization: ({ organization, user }, ctx) =>
          deleteOrganizationWhole(
            { organizationId: organizationIdOf(organization.id), userId: userIdOf(user.id) },
            ctx,
          ),
      },
      sendInvitationEmail: async (data) => {
        const acceptUrl = buildInvitationUrl(frontendUrl, {
          id: data.id,
          email: data.email,
          role: data.role,
          inviterName: data.inviter.user.name,
        });
        await emailQueue.add('invitation', {
          to: data.email,
          organizationName: data.organization.name,
          inviterName: data.inviter.user.name,
          role: data.role,
          organizationId: data.organization.id,
          url: acceptUrl,
        });
      },
    }),
    // Several accounts signed in on one device: a signed
    // `<session cookie>_multi-<token>` cookie per account beside the main one.
    // Which one a request acts as is the account selection middleware's
    // (`account-selection.adapter.ts`); its own routes are closed above.
    multiSession({ maximumSessions: DEVICE_ACCOUNTS_MAX }),
    // Accepts `Authorization: Bearer <session token>`. Used by the API's own
    // auth guard, which mints a short-lived delegated session for a scoped
    // credential so the organization, admin and profile façades — which
    // resolve the caller through Better Auth — keep working for API tokens and
    // MCP clients.
    bearer(),
    // Turns the app into an OAuth 2.1 provider for MCP clients: discovery
    // metadata, dynamic client registration, authorization and token endpoints.
    // Clients ask for scopes from the shared catalog and the user approves (or
    // narrows) them on the consent screen.
    mcp({
      loginPage: `${frontendUrl}/login`,
      // The plugin hands *these* options — not `oidcConfig` — to the discovery
      // metadata builder, which otherwise advertises only the OIDC standard
      // scopes. Publishing the catalog here is what lets an MCP client see
      // which permissions this deployment actually offers.
      ...({ metadata: { scopes_supported: OAUTH_SCOPES_SUPPORTED } } as object),
      oidcConfig: {
        loginPage: `${frontendUrl}/login`,
        scopes: [...SCOPES],
        defaultScope: DEFAULT_OAUTH_SCOPES.join(' '),
        consentPage: `${frontendUrl}/oauth/consent`,
        // MCP clients are public clients that register themselves on first use.
        allowDynamicClientRegistration: true,
        requirePKCE: true,
        storeClientSecret: 'hashed',
        accessTokenExpiresIn: Duration.hours(1).toSeconds(),
        refreshTokenExpiresIn: Duration.days(30).toSeconds(),
        // Mirrored here for the OIDC discovery document, which is built from
        // `oidcConfig` rather than the plugin options above.
        metadata: { scopes_supported: OAUTH_SCOPES_SUPPORTED },
      },
    }),
  ],
});

export type Auth = typeof auth;

/**
 * Release the connections the auth instance opened: its own `pg` pool, and the
 * email queue's Redis connection once an email was queued. Either keeps the
 * Node event loop alive, so a **short-lived script** that uses `auth` — the
 * seed — finishes its work and then hangs forever instead of exiting. The API
 * does not call this: Nest closes the email queue with the application
 * (`AuthEmailQueue`), and the pool lives as long as the process.
 */
export async function closeAuthConnections(): Promise<void> {
  await Promise.all([pool.end(), emailQueue.close()]);
}
