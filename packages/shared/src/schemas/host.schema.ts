import { z } from 'zod';
import { DIRECTORY_NAME_MAX_CHARS, FS_FIND_MIN_QUERY } from '../protocol/folder-names.js';
import {
  HOST_DEVICE_SCREEN_WIDTH_MAX_CHARS,
  HOST_DEVICE_SCREEN_WIDTH_PATTERN,
  HOST_IDLE_STOP_MAX_CHARS,
  HOST_IDLE_STOP_PATTERN,
  HOST_PREFERENCE_SWITCHES,
  HOST_RELEASE_CHANNELS,
  type HostPreferenceName,
  type HostPreferenceSwitch,
  type HostReleaseChannel,
} from '../protocol/host-preferences.js';
import { listPageSchema } from './pagination.schema.js';
import { hostFactsSchema, hostNameSchema, hostPathSchema } from './primitives.js';
import { uuidSchema } from './scalars.js';

/**
 * A host belongs to a **person**, not a workspace: one laptop is paired once
 * and every workspace its owner is in borrows it.
 */

/**
 * `POST /hosts/pairing`. The machine is named *before* it exists — the token
 * carries the intended name and the host adopts it at registration, so nobody
 * has to rename a box that defaulted to its hostname.
 */
export const mintPairingTokenSchema = z.object({
  name: hostNameSchema,
  /**
   * The caller's token this one replaces: Add host's "New token". It is revoked
   * in the same write that mints the new one, so a failed mint leaves it
   * spendable and a failed revoke mints nothing.
   */
  replaces: uuidSchema.optional(),
});

export type MintPairingTokenDto = z.infer<typeof mintPairingTokenSchema>;

/**
 * `POST /hosts/register`, the runner's first HTTP call: the registration
 * token, the name the runner detected, the host's Ed25519 public key, and the
 * host's facts.
 *
 * The public key travels with the token so a retry after a dropped response is
 * idempotent: redemption and host insert commit together, and a second attempt
 * with the same fingerprint returns the same host.
 *
 * `facts` is the **same `hostFactsSchema` the link's `hello` and `heartbeat`
 * carry**, not an opaque bag. Registration and the link describe one machine, so
 * they validate one shape.
 */
export const registerHostSchema = z.object({
  token: z.string().min(1),
  name: hostNameSchema,
  /** Base64, as the runner encodes the raw Ed25519 key. */
  publicKey: z.string().min(1).base64(),
  facts: hostFactsSchema.optional(),
});

export type RegisterHostDto = z.infer<typeof registerHostSchema>;

/** `PATCH /hosts/{id}`. The name is display-only; nothing on disk derives from it. */
export const renameHostSchema = z.object({
  name: hostNameSchema,
});

export type RenameHostDto = z.infer<typeof renameHostSchema>;

/**
 * What a host row says about itself, in one word — the Settings hosts list's
 * right-hand column. Derived on read from three facts, never stored:
 *
 * - `unpaired` — removed, from either end. Only a read that asked for
 *   unpaired hosts ever sees it;
 * - `offline` — no heartbeat inside the online window;
 * - `running` — online, with at least one session whose agent is up;
 * - `idle` — online, with nothing running on it.
 *
 * The order is the precedence: an unpaired host is never also offline, and an
 * offline host is never "running" on the strength of sessions it cannot hear.
 */
export const HOST_STATUSES = ['running', 'idle', 'offline', 'unpaired'] as const;

export type HostStatus = (typeof HOST_STATUSES)[number];

/**
 * `GET /hosts`. Unpaired hosts are left out unless asked for: Settings lists
 * the machines a session can still start on, and a removed host there reads
 * as one that came back. `include=unpaired` is for a reader that still needs a
 * removed host's name, such as a session that ran on it.
 */
export const listHostsQuerySchema = z.object({
  include: z.literal('unpaired').optional(),
});

export type ListHostsQueryDto = z.infer<typeof listHostsQuerySchema>;

/** `GET /hosts/page`: the same hosts, walked by cursor. */
export const listHostsPageQuerySchema = listHostsQuerySchema.extend(listPageSchema.shape);

export type ListHostsPageQueryDto = z.infer<typeof listHostsPageQuerySchema>;

/**
 * `GET /hosts/{id}/timeline`: newest first, keyset-paginated. `before` is the
 * opaque `next` of the previous page.
 */
export const hostTimelineQuerySchema = z.object({
  before: z.string().min(1).max(200).optional(),
  limit: z.coerce.number<number>().int().min(1).max(100).default(50),
});

export type HostTimelineQueryDto = z.infer<typeof hostTimelineQuerySchema>;

/**
 * `GET /hosts/{id}/folders`: one directory on the host for the folder picker,
 * listed by its runner. Absent `path` is the home directory of the user the
 * runner runs as.
 */
export const hostFoldersQuerySchema = z.object({
  path: hostPathSchema.optional(),
});

export type HostFoldersQuery = z.infer<typeof hostFoldersQuerySchema>;

/**
 * `GET /hosts/{id}/folders/search`: the folders under the host's home whose
 * name holds `q`, found by its runner's bounded walk (`fs.find`).
 */
export const hostFolderSearchQuerySchema = z.object({
  q: z.string().trim().min(FS_FIND_MIN_QUERY).max(DIRECTORY_NAME_MAX_CHARS),
});

export type HostFolderSearchQuery = z.infer<typeof hostFolderSearchQuerySchema>;

/**
 * `PUT /hosts/{id}/preferences`: the host's settings chosen from the console.
 * Each field
 * given replaces the host's choice, `default` clears it; one the runner's
 * environment sets on the host stays as it is. The forms are the ones the
 * runner's variables take. The browser, screen and exec switches are not
 * here: they are the bots' (`host.settings.set`) and the host's own.
 */
export const hostPreferencesChangeSchema = z
  .object({
    idleStop: z.string().max(HOST_IDLE_STOP_MAX_CHARS).regex(HOST_IDLE_STOP_PATTERN).optional(),
    agentUpdates: z.enum(HOST_PREFERENCE_SWITCHES).optional(),
    whatsapp: z.enum(HOST_PREFERENCE_SWITCHES).optional(),
    telegram: z.enum(HOST_PREFERENCE_SWITCHES).optional(),
    deviceScreenWidth: z
      .string()
      .max(HOST_DEVICE_SCREEN_WIDTH_MAX_CHARS)
      .regex(HOST_DEVICE_SCREEN_WIDTH_PATTERN)
      .optional(),
    releaseChannel: z.enum(HOST_RELEASE_CHANNELS).optional(),
  })
  .strict();

export type HostPreferencesChangeDto = z.infer<typeof hostPreferencesChangeSchema>;

/**
 * `GET` and `PUT /hosts/{id}/preferences`: each preference as it is in effect
 * on the host, which of them its environment pins, and whether the runner is
 * restarting to apply the change the answer is for.
 */
export interface HostPreferencesDto {
  idleStop: string;
  agentUpdates: HostPreferenceSwitch;
  whatsapp: HostPreferenceSwitch;
  telegram: HostPreferenceSwitch;
  deviceScreenWidth: string;
  releaseChannel: HostReleaseChannel;
  pinned: HostPreferenceName[];
  restarting: boolean;
}

export type { HostPreferenceName, HostPreferenceSwitch, HostReleaseChannel };
