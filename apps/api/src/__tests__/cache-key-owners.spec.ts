import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { WorkspaceRepository } from '../github/application/pull-requests/pull-request-access.port';
import {
  closedSnapshotKey,
  listingKey,
  openListingKeys,
  snapshotKey,
} from '../github/application/pull-requests/pull-request-cache.policy';
import {
  installationRepositoriesKey,
  repositoryKey,
} from '../github/application/repositories/repository-cache.policy';
import type { GithubCredential } from '../github/infrastructure/github-pulls.port';
import { desktopTicketKey } from '../hosts/application/desktop/desktop-ticket.port';
import { attachTicketKey } from '../sessions/application/session-lookup.port';

/**
 * Two owners writing one namespace read each other's entries as their own
 * type, and a renamed one loses every entry the running release wrote: a
 * replay marker or a lock as much as a cached list. So each namespace is
 * written once here, beside the one file that builds it, and a change to
 * either is a decision this list shows.
 */
const OWNERS: Record<string, string> = {
  attach: 'sessions/application/session-lookup.port.ts',
  'authz:roles:v1': 'roles/application/ability.factory.ts',
  'bot-suggestion': 'bots-chat/application/messages/bot-suggestion.resolver.ts',
  'bots:chatgpt:poll': 'bots/commands/poll-chatgpt-login/poll-chatgpt-login.command-handler.ts',
  'bots:chatgpt:refresh': 'bots/application/model-access/chatgpt-credential.resolver.ts',
  'calendar:google-state': 'calendar/application/google-connect-state.resolver.ts',
  'cloud-agents:cursor:models': 'cloud-agents/infrastructure/cursor-cloud-agents.gateway.ts',
  'cloud-agents:cursor:repository-list':
    'cloud-agents/infrastructure/cursor-cloud-agents.gateway.ts',
  'cloud-file': 'sessions/infrastructure/storage-cloud-files.adapter.ts',
  'delegated-session': 'auth/infrastructure/delegated-session.adapter.ts',
  'delegated-session-generation': 'auth/infrastructure/delegated-session.adapter.ts',
  desktop: 'hosts/application/desktop/desktop-ticket.port.ts',
  'github:branch-list':
    'github/queries/list-repository-branches/list-repository-branches.query-handler.ts',
  'github:branches-generation':
    'github/queries/list-repository-branches/list-repository-branches.query-handler.ts',
  'github:install-state': 'github/application/installations/install-state.resolver.ts',
  'github:pulls': 'github/application/pull-requests/pull-request-cache.policy.ts',
  'github:pulls:open-graph': 'github/application/pull-requests/pull-request-cache.policy.ts',
  'github:pulls:snapshot': 'github/application/pull-requests/pull-request-cache.policy.ts',
  'github:pulls:snapshot:nochecks': 'github/application/pull-requests/pull-request-cache.policy.ts',
  'github:repository-list': 'github/application/repositories/repository-cache.policy.ts',
  'github:repository': 'github/application/repositories/repository-cache.policy.ts',
  'github:user-grant:refresh': 'github/application/credentials/github-user-grant.resolver.ts',
  'host-assertion:jti': 'hosts/application/credentials/host-assertion.resolver.ts',
  'mail:gmail-state': 'mail/application/gmail-connect-state.resolver.ts',
  'routine-webhook:signature': 'automations/application/routines/routine-webhook.resolver.ts',
  'session-image': 'links/infrastructure/cache-parked-file.adapter.ts',
  'session-image:owner': 'links/infrastructure/cache-parked-file.adapter.ts',
  'session-image:staged': 'links/infrastructure/cache-parked-file.adapter.ts',
  'slack:name': 'slack/infrastructure/slack-web-api.gateway.ts',
  'slack:unscoped-names': 'slack/infrastructure/slack-web-api.gateway.ts',
  'weather:aemet': 'bots-chat/modules/places/infrastructure/aemet-weather.gateway.ts',
  'weather:world': 'bots-chat/modules/places/infrastructure/world-weather.gateway.ts',
};

const SRC = resolve(__dirname, '..');

function sources(): { file: string; text: string }[] {
  return readdirSync(SRC, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /(?<!\.spec|\.spec-support|\.d)\.ts$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => !path.includes('__tests__'))
    .map((path) => ({ file: relative(SRC, path), text: readFileSync(path, 'utf8') }));
}

/** The first argument of each `cacheKey(...)`: a literal, or a constant of the same file. */
function namespacesIn(text: string): string[] {
  return [...text.matchAll(/\bcacheKey(?:<[^(]*?>)?\(\s*(?:'([^']+)'|([\w.]+))/g)].map(
    ([call, literal, name]) => {
      const value = literal ?? text.match(new RegExp(`const ${name} = '([^']+)'`))?.[1];
      if (!value) throw new Error(`${call} names no namespace this test can read`);
      return value;
    },
  );
}

describe('Cache key owners', () => {
  const files = sources();

  it('has one owner for every namespace, and lists them all', () => {
    const found = files.flatMap(({ file, text }) =>
      [...new Set(namespacesIn(text))].map((namespace) => `${namespace} -> ${file}`),
    );

    expect(found.sort()).toEqual(
      Object.entries(OWNERS)
        .map(([namespace, file]) => `${namespace} -> ${file}`)
        .sort(),
    );
  });

  it('leaves no cache call with a key written in place', () => {
    const inPlace = files.flatMap(({ file, text }) =>
      [...text.matchAll(/\bcache\s*\.\w+(?:<[^(]*?>)?\(\s*['"`][^,)]*/g)].map(
        ([call]) => `${file}: ${call}`,
      ),
    );

    expect(inPlace).toEqual([]);
  });

  it('writes the shared keys as the running release does', () => {
    const credential: GithubCredential = { token: 't', bucket: 'installation:7' };
    const scoped: GithubCredential = { ...credential, cacheScope: 'user:ana' };
    const repository = { githubRepoId: 42 } as WorkspaceRepository;
    const at = '2026-01-01T00:00:00Z';

    expect(attachTicketKey('t')).toBe('attach:t');
    expect(desktopTicketKey('t')).toBe('desktop:t');
    expect(installationRepositoriesKey('i-1')).toBe('github:repository-list:i-1');
    expect(repositoryKey(7, 42)).toBe('github:repository:7:42');
    expect(openListingKeys(credential, repository)).toEqual({
      graph: 'github:pulls:open-graph:installation:7:42',
      rest: 'github:pulls:open:installation:7:42',
    });
    expect(listingKey(scoped, repository, 'closed')).toBe('github:pulls:closed:user:ana:42');
    expect(snapshotKey(credential, repository, 9, at)).toBe(
      `github:pulls:snapshot:installation:7:42:9:${at}`,
    );
    expect(closedSnapshotKey(credential, repository, 9, at)).toBe(
      `github:pulls:snapshot:nochecks:installation:7:42:9:${at}`,
    );
  });
});
