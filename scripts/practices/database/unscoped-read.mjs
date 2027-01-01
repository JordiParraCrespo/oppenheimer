/**
 * A read of a workspace's rows says which workspace: it starts from the caller's
 * scope, or holds `organizationId` to a value (`ownerUserId` for a host, which
 * is a person's). One that crosses workspaces on purpose says why above it; the
 * ones that did so before this was checked are listed below.
 *
 * This proves that a statement names a workspace. That it is the caller's own,
 * and that a listed method is under a reason that is true of it, stays with a
 * reviewer.
 */
import ts from 'typescript';
import { isApi, isProduction } from '../support/paths.mjs';
import {
  calledName,
  entityOf,
  isFunction,
  meaningsOf,
  methodCallsIn,
  namesIn,
  tablesWritten,
  wholeChain,
  wordsOf,
} from '../support/statements.mjs';

/**
 * Why a read may cross workspaces, and those that did before this was checked: by
 * file under `apps/api/src`, each method with how many of its reads cross. A new
 * one is excused where it stands and not added here.
 */
export const ACROSS_WORKSPACES = {
  'No person asked: a sweep, a queued job, a script, a host, a vendor': {
    'automations/database/automation-run.repository.ts': {
      claimSlot: 1,
      countLive: 1,
      findClaimedAtForSystem: 1,
      findLiveDispatchedBefore: 1,
      findOneBySessionForSystem: 1,
      findOneForSystem: 1,
      findStartedSessionForSystem: 1,
    },
    'automations/database/automation.repository.ts': {
      findLiveOnHostForSystem: 1,
      findOneByIdForSystem: 1,
      findOneClaimedByRunForSystem: 2,
      fireDueSchedules: 2,
    },
    'bots-chat/database/bot-approval.repository.ts': { findForRun: 1 },
    'bots-chat/database/bot-attachment.repository.ts': { findUnclaimedBefore: 1 },
    'bots-chat/database/bot-loop.repository.ts': { findForRun: 1 },
    'bots-chat/modules/work/database/bot-subscription.repository.ts': {
      findForTerminalWatch: 1,
      findForWake: 1,
    },
    'bots-chat/database/bot-turn.repository.ts': { findForRun: 1, isCancelRequested: 1 },
    'bots/database/bot.repository.ts': { findForHomeHost: 1 },
    'database/seed.ts': { seed: 1 },
    'github/database/github-installation.repository.ts': { applyStatusChange: 1 },
    'mail/database/gmail-connection.repository.ts': { findManyForSystem: 1 },
    'mail/database/mail-send.repository.ts': { findByApproval: 1, findDue: 1 },
    'mail/database/mail-watch-state.repository.ts': { findMany: 1 },
    'pull-requests/database/pull-request.repository.ts': { organizationsTrackingForSystem: 1 },
    'sessions/database/session-cloud-chat.repository.ts': { deferWakeWhileLeased: 1 },
    'sessions/database/session-meter.repository.ts': { recordForHost: 1 },
    'sessions/database/work-session.repository.ts': {
      findStoppedToSettleForMachine: 1,
      findUnresolvedForHostForMachine: 1,
      findUnresolvedOnHostForSystem: 1,
    },
  },
  'A person asks too: the caller named beside it checks whose row it is': {
    'github/database/github-installation.repository.ts': {
      findLiveByGithubInstallationId: 1, // ConnectInstallationCommandHandler
      findOneByIdForTokenMint: 1, // PrepareSessionCommandHandler
    },
    'hosts/database/host.repository.ts': {
      findOneByIdForMachine: 1, // PrepareSessionCommandHandler
    },
    'sessions/database/work-session.repository.ts': {
      findAttachTargetForMachine: 1, // BrowserAttachGateway
      findOneByIdForMachine: 1, // SessionShareAccessResolver, BrowserAttachGateway
    },
    'slack/database/slack-account.repository.ts': {
      findByBotForSystem: 1, // CheckSlackChannelsQueryHandler
    },
    'telegram/database/telegram-account.repository.ts': {
      findByHostForSystem: 1, // TelegramHostAccountResolver
    },
    'whatsapp/database/whatsapp-account.repository.ts': {
      findByHostForSystem: 1, // LinkWhatsappCommandHandler
    },
  },
  'The key is the permission: a link’s slug, a token’s hash': {
    'artifacts/database/artifact.repository.ts': { findByShareSlug: 1 },
    'automations/database/automation-webhook.repository.ts': { findByTokenHash: 1 },
    'hosts/database/host-pairing-token.repository.ts': { findOneByHash: 1 },
    'sessions/modules/sharing/database/session-share.repository.ts': {
      findOneById: 1,
      findOneBySlug: 1,
    },
  },
  'One person’s own rows, whichever workspace holds them': {
    'api-tokens/database/organization-membership.repository.ts': { findOrganizationIdsForUser: 1 },
    'auth/infrastructure/better-auth.config.ts': { auth: 1 },
    'organizations/database/invitation.repository.ts': { pendingPage: 1 },
    'organizations/database/organization-access.repository.ts': { revokeFor: 1 },
    'organizations/database/organization.repository.ts': { findWorkspacesOf: 1 },
    'organizations/database/personal-workspace.repository.ts': { provision: 1 },
    'organizations/database/workspace-lookup.repository.ts': { ownedBy: 1 },
    'sessions/database/session-mute.repository.ts': { mutedAmong: 1 },
  },
  'Inside a repository: a step on a row it holds in its workspace, or a query its methods narrow': {
    'automations/database/automation-run.repository.ts': { firingOfCause: 1, insertFiring: 1 },
    'automations/database/automation.repository.ts': { assemble: 2 },
    'bots-chat/database/bot-turn.repository.ts': { enqueueContinuation: 1, enqueueOnce: 1 },
    'mail/database/mail-send.repository.ts': { sentSince: 1 },
    'organizations/database/member.repository.ts': { membershipQuery: 1 },
    'projects/database/project.repository.ts': { repositoriesOf: 1 },
    'sessions/database/session-checkout.repository.ts': { findForSession: 1, findForSessions: 1 },
    'sessions/database/session-cloud-run.repository.ts': { findForSessions: 1 },
    'sessions/database/session-turn.repository.ts': { findLatest: 1, findLatestForSessions: 1 },
    'sessions/database/work-session.repository.ts': { createIfUnclaimed: 1, lock: 1, running: 1 },
  },
  'Whether a key is taken, by anyone at all': {
    'sessions/database/session-attention.repository.ts': { record: 1 },
  },
};

/** The columns that say whose a row is. A table with both is a workspace's. */
const OWNER_COLUMNS = ['organizationId', 'ownerUserId'];

/** Stands for the caller's scope among a statement's words, whichever column it narrows by. */
const SCOPE = '{scope}';
const SCOPES = new Set(['scopedQuery', 'applyAccessScope']);

/** An object's `organizationId` that picks the column, or leaves it open, instead of comparing it. */
const NOT_A_VALUE = /^(true|false|null|undefined|'\w+'|Not\(.*)$/s;

const FINDS = /^(find|count|exist|sum|average|minimum|maximum)/;
const BUILDS = /^(createQueryBuilder|unscopedQuery)$/;
const CHANGES = /^(insert|update|delete)$/;

/** The tables whose rows have an owner, and their entities, with the column that says which. */
function ownedTables(tree) {
  const owned = new Map();
  for (const path of tree.list('apps/api/src')) {
    if (!path.endsWith('.orm-entity.ts')) continue;
    const text = tree.read(path);
    const column = OWNER_COLUMNS.find((name) => new RegExp(`^\\s+${name}[!?]?:`, 'm').test(text));
    if (!column) continue;
    owned.set(text.match(/export class (\w+)/)?.[1], column);
    owned.set(text.match(/@Entity\('([^']+)'/)?.[1], column);
  }
  return owned;
}

/** What a node that is no SQL says about whose rows are read: a call that scopes, or `{ organizationId }`. */
function ownerWords(node) {
  if (ts.isCallExpression(node)) return SCOPES.has(calledName(node)) ? SCOPE : null;
  const isKey = ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node);
  if (!isKey || !OWNER_COLUMNS.includes(node.name.text)) return null;
  const isOpen = NOT_A_VALUE.test(node.initializer?.getText() ?? '');
  return isOpen ? null : `${node.name.text} = $`;
}

/** Whether words hold a column to a value: compared with one, in a tuple, or as a row of parameters. */
function holds(words, column) {
  if (words.includes(SCOPE)) return true;
  const shapes = [
    `${column}"?\\s*(=|IN|IS NOT DISTINCT FROM)\\s*(ANY\\s*)?\\(?\\s*[$:]`,
    `"${column}"[^)=]*\\)\\s*(IN|=)\\s*\\(`,
    `\\$\\d+(::\\w+)?\\s+AS\\s+"${column}"`,
  ];
  return shapes.some((shape) => new RegExp(shape, 'i').test(words));
}

/** The names called along a chain, last first. */
function callsOf(chain) {
  if (!ts.isCallExpression(chain)) return [];
  return [calledName(chain), ...callsOf(chain.expression.expression ?? chain.expression)];
}

/** `query(sql, parameters)`, unless it changes rows. */
function sqlRead(call, names) {
  const [sql = '', ...parameters] = call.arguments.map((argument) =>
    wordsOf(argument, names, ownerWords),
  );
  if (tablesWritten(sql).length > 0) return null;
  const tables = [...sql.matchAll(/\b(?:FROM|JOIN)\s+"?(\w+)"?/gi)].map(([, table]) => table);
  // The parameters count too: ids that a scoped read answered are of its rows.
  return { tables, words: [sql, ...parameters].join(' ') };
}

/** A finder's or a query builder's read, with everything that narrows it. */
function repositoryRead(call, names) {
  const chain = wholeChain(call);
  if (callsOf(chain).some((name) => CHANGES.test(name))) return null;
  const { parent } = chain;
  const later = ts.isVariableDeclaration(parent) ? meaningsOf(parent.name.text, parent, names) : [];
  const scopedBy = ownerWords(parent) ?? '';
  const words = [chain, ...later].map((node) => wordsOf(node, names, ownerWords));
  return { tables: [entityOf(call, names)], words: [scopedBy, ...words].join(' ') };
}

function readBy(call, names) {
  const name = calledName(call);
  if (name === 'query') return sqlRead(call, names);
  return FINDS.test(name) || BUILDS.test(name) ? repositoryRead(call, names) : null;
}

/** The first table of a read that names nobody's rows; undefined when it says whose, or reads none. */
function ownerlessTable(read, owned) {
  const tables = read?.tables.filter((table) => owned.has(table)) ?? [];
  return tables.some((table) => holds(read.words, owned.get(table))) ? undefined : tables[0];
}

/** The name a read is listed by: its method or function, or the constant of the file it is inside. */
function listedName(node) {
  const isListed = (at) =>
    isFunction(at) || (ts.isVariableDeclaration(at) && ts.isSourceFile(at.parent.parent.parent));
  return ts.findAncestor(node, isListed)?.name?.getText();
}

const listedIn = (path) =>
  Object.assign(
    {},
    ...Object.values(ACROSS_WORKSPACES).map((files) => files[path.replace('apps/api/src/', '')]),
  );

export default {
  rule: 'apps/api/CONTRIBUTING.md#3. Query boundaries',
  fix: 'Start from `this.scopedQuery(scope)`, or hold `"organizationId"` to the caller’s in the statement itself. One that has to cross workspaces says so above it: `// allow(unscoped-read): <who asks, and why no workspace is known>`.',
  excusable: true,
  reads: (path) => isApi(path) && isProduction(path),
  prepare: ownedTables,
  file(file) {
    const names = namesIn(file.source);
    const crossing = new Map();
    for (const node of methodCallsIn(file.source)) {
      const table = ownerlessTable(readBy(node, names), file.facts);
      if (!table) continue;
      const name = listedName(node);
      crossing.set(name, [...(crossing.get(name) ?? []), { node, table }]);
    }

    const listed = listedIn(file.path);
    for (const [name, reads] of crossing) {
      if (reads.length <= (listed[name] ?? 0)) continue;
      for (const { node, table } of reads) file.hit(node, `reads ${table} of any workspace`);
    }
    for (const [name, count] of Object.entries(listed)) {
      const left = crossing.get(name)?.length ?? 0;
      if (left < count)
        file.hit(1, `${name} is listed for ${count} such reads and has ${left}: correct the list`);
    }
  },
};
