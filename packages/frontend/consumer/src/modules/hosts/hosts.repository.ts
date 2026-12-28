import { type HostResponseDto, heyApiSdk } from '@oppenheimer/api-client';
import { AppError, callApi } from '@oppenheimer/frontend-core/kernel';
import type {
  HostPreferencesChangeDto,
  HostPreferencesDto,
} from '@oppenheimer/shared/schemas/host';
import { injectable } from 'inversify';
import { readEvery } from '../read-every';
import {
  HostEntity,
  type HostFinding,
  type HostFolderSearch,
  type HostFolders,
  type HostPairing,
  type HostPairingToken,
} from './host.entity';
import { HostsErrors } from './hosts.errors';

/** The wire shapes are the generated client's, never mirrored here. */
type HostDto = HostResponseDto;

function toEntity(data: HostDto): HostEntity {
  return new HostEntity(
    data.id,
    data.name,
    data.online,
    data.hostname ?? null,
    data.os ?? null,
    data.arch ?? null,
    data.runnerVersion ?? null,
    data.lastSeenAt ? new Date(data.lastSeenAt) : null,
    new Date(data.createdAt),
    {
      status: data.status,
      runningSessionCount: data.runningSessionCount,
      osName: data.machine?.osName ?? null,
      cpuCount: data.machine?.cpuCount ?? null,
      memoryTotalBytes: data.machine?.memoryTotalBytes ?? null,
      cloudProvider: data.machine?.cloudProvider ?? null,
      countryCode: data.network?.countryCode ?? null,
      city: data.network?.city ?? null,
      asnOrg: data.network?.asnOrg ?? null,
      roundTripMillis: data.vitals?.roundTripMillis ?? null,
      startsCloud: {
        'claude-code': data.startsCloudSessions ?? null,
        codex: data.startsCodexCloudSessions ?? null,
        antigravity: data.startsAntigravityCloudSessions ?? null,
      },
      claudeAccount: data.claudeAccount ?? null,
    },
  );
}

@injectable()
export class HostsRepository {
  findAll(): Promise<HostEntity[]> {
    return callApi(HostsErrors.FETCH_LIST_FAILED, async (api) => {
      const data = await readEvery(api, (query) => heyApiSdk.findHostsPage({ query }));
      return data.map(toEntity);
    });
  }

  /**
   * Mint the registration token Add host pastes; the host appears once its
   * runner dials in.
   *
   * The machine is named before it exists, because the token carries the name
   * the runner will adopt. `replaces` is Add host's "New token": the API revokes
   * that token in the same write, so a refused mint leaves it spendable.
   */
  pair(name: string, replaces?: string): Promise<HostPairing> {
    return callApi(HostsErrors.PAIR_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.mintPairingToken({ body: replaces ? { name, replaces } : { name } }),
      );
      return {
        id: data.id,
        installCommand: data.installCommand,
        agentPrompt: data.agentPrompt,
        installScriptSha256: data.installScriptSha256 ?? null,
        expiresAt: new Date(data.expiresAt),
        redeemedHostId: data.redeemedHostId ?? null,
      };
    });
  }

  pairings(): Promise<HostPairingToken[]> {
    return callApi(HostsErrors.FETCH_LIST_FAILED, async (api) => {
      const data = await readEvery(api, (query) => heyApiSdk.findPairingTokensPage({ query }));
      return data.map((token) => ({
        id: token.id,
        expiresAt: new Date(token.expiresAt),
        redeemedHostId: token.redeemedHostId ?? null,
      }));
    });
  }

  /** Display only: nothing on any machine derives from a host's name. */
  rename(id: string, name: string): Promise<HostEntity> {
    return callApi(HostsErrors.RENAME_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.renameHost({ path: { id }, body: { name } }));
      return toEntity(data);
    });
  }

  /**
   * One directory of the host, through its runner: `path` absolute, or absent
   * for the home directory. The failure keeps the API's code (`SESSIONS_026`
   * to `SESSIONS_031`), which is how the picker tells "no such folder" from
   * "the host is away".
   */
  findFolders(id: string, path?: string): Promise<HostFolders> {
    return callApi(HostsErrors.FETCH_FOLDERS_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.findHostFolders({ path: { id }, query: path ? { path } : {} }),
      );
      return {
        path: data.path,
        parent: data.parent ?? null,
        home: data.home,
        branch: data.branch ?? null,
        entries: data.entries.map((entry) => ({
          name: entry.name,
          path: entry.path,
          branch: entry.branch ?? null,
        })),
        truncated: data.truncated,
        recent: data.recent.map((folder) => ({
          path: folder.path,
          lastUsedAt: new Date(folder.lastUsedAt),
        })),
      };
    });
  }

  /**
   * The folders under the host's home whose name holds `text`, found by its
   * runner now. Fails as `findFolders` does, with the API's code kept.
   */
  searchFolders(id: string, text: string): Promise<HostFolderSearch> {
    return callApi(HostsErrors.SEARCH_FOLDERS_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.searchHostFolders({ path: { id }, query: { q: text } }),
      );
      return {
        home: data.home,
        entries: data.entries.map((entry) => ({ path: entry.path, branch: entry.branch ?? null })),
        truncated: data.truncated,
      };
    });
  }

  /**
   * The host's settings as its runner has them in effect, asked of it now:
   * `SESSIONS_061` offline, `SESSIONS_062` a runner too old to say.
   */
  preferences(id: string): Promise<HostPreferencesDto> {
    return callApi(HostsErrors.FETCH_PREFERENCES_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findHostPreferences({ path: { id } }));
      return {
        idleStop: data.idleStop,
        agentUpdates: data.agentUpdates,
        whatsapp: data.whatsapp,
        telegram: data.telegram,
        deviceScreenWidth: data.deviceScreenWidth,
        releaseChannel: data.releaseChannel,
        pinned: data.pinned,
        restarting: data.restarting,
      };
    });
  }

  /**
   * What the host's runner finds on it now, or `null` from a runner too old to
   * be asked, which is no fault of the host. It can take ten seconds.
   */
  async diagnosis(id: string): Promise<HostFinding[] | null> {
    try {
      return await callApi(HostsErrors.FETCH_DIAGNOSIS_FAILED, async (api) => {
        const data = await api.body(heyApiSdk.findHostDiagnosis({ path: { id } }));
        return data.findings.map((finding) => ({
          check: finding.check,
          status: finding.status,
          code: finding.code,
          says: finding.says,
          fix: finding.fix,
          since: finding.since ? new Date(finding.since) : null,
        }));
      });
    } catch (error) {
      if (error instanceof AppError && error.code === 'HOSTS_011') return null;
      throw error;
    }
  }

  /** Changes the host's settings; the answer is what its runner saved, and whether it restarts. */
  updatePreferences(id: string, change: HostPreferencesChangeDto): Promise<HostPreferencesDto> {
    return callApi(HostsErrors.SAVE_PREFERENCES_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.updateHostPreferences({ path: { id }, body: change }));
      return {
        idleStop: data.idleStop,
        agentUpdates: data.agentUpdates,
        whatsapp: data.whatsapp,
        telegram: data.telegram,
        deviceScreenWidth: data.deviceScreenWidth,
        releaseChannel: data.releaseChannel,
        pinned: data.pinned,
        restarting: data.restarting,
      };
    });
  }

  /**
   * Ask a connected host's runner for the newest release on its channel. Done
   * is not this answer: the row's runner version changes when the updated
   * runner reconnects. `HOSTS_008` when the host is not connected.
   */
  updateRunner(id: string): Promise<void> {
    return callApi(HostsErrors.UPDATE_FAILED, async (api) => {
      await api.result(heyApiSdk.updateHostRunner({ path: { id } }));
    });
  }

  /**
   * `wipe` also cleans the machine up: its runner closes every session, removing
   * each worktree without pushing. Only a host online now hears it.
   */
  remove(id: string, wipe = false): Promise<void> {
    return callApi(HostsErrors.REMOVE_FAILED, async (api) => {
      await api.result(
        wipe ? heyApiSdk.wipeHost({ path: { id } }) : heyApiSdk.unpairHost({ path: { id } }),
      );
    });
  }

  /**
   * A pass to open the host's desktop. Never cached and never retried on its
   * own: the ticket is single use and sixty seconds.
   */
  issueDesktopTicket(id: string): Promise<{ ticket: string; url: string }> {
    return callApi(HostsErrors.DESKTOP_TICKET_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.issueDesktopTicket({ path: { id } }));
      return { ticket: data.ticket, url: data.url };
    });
  }
}
