import type { FlagDefinition, FlagValue } from './types.js';

/**
 * The feature-flag catalog — every flag the code may read, and the only place
 * one is declared.
 *
 * A key here is what `useFeatureFlag`, `FlagEvaluatorPort.isEnabled` and
 * `@RequireFlag` accept, so a typo is a compile error and deleting a flag
 * breaks every reader that still names it. The database holds only targeting
 * for these keys; it cannot invent a flag the code does not know about, and a
 * row whose key has left this file is ignored.
 *
 * Adding one:
 *
 * 1. Add the entry. Pick the `kind` honestly — a `release` flag is debt with a
 *    due date (`expiresAt`), and `pnpm check:flags` fails CI once it passes.
 * 2. A boolean flag's `defaultValue` is `true`, always: a feature ships on,
 *    for everyone, before anyone saves targeting and whenever the flag service
 *    cannot answer, and the flag is how it is turned off or narrowed — the
 *    console has no flags screen to switch one on from. `pnpm check:flags`
 *    fails a boolean flag that defaults to `false`. Switching a flag *off*
 *    serves `false` (or the default variant) whatever its default, so a
 *    pulled flag goes dark.
 * 3. Set `client: false` unless a client renders something differently for it.
 *    A server-only flag never goes over the wire.
 *
 * Removing one: delete the entry and every reader the compiler then names.
 */
export const FEATURE_FLAGS = {
  /**
   * Kill switch for minting API tokens. Live by default; switching it off stops
   * new tokens being created (the API refuses with `FLAG_003`, and a client
   * that offers token creation hides it) without touching tokens that already
   * exist.
   */
  api_token_creation: {
    description: 'Allow users to create new personal API tokens.',
    kind: 'ops',
    owner: 'platform',
    type: 'boolean',
    defaultValue: true,
    client: true,
    bucketBy: 'user',
  },
  /**
   * The console's workspace change feed (`GET /v1/events`). On, each console
   * tab holds one Server-Sent Events stream and refetches what a change
   * names as it happens; off, the API refuses the stream (`FLAG_003`). While
   * a stream is live, the polls whose facts it carries stand down; they poll
   * again the moment it drops. On by default, like every flag; targeting
   * narrows it by workspace. A tab that is
   * already streaming closes it the next time it reads the flag off (a
   * refocus refetches flags); until then the API keeps serving the open one.
   */
  workspace_event_stream: {
    description:
      'Push workspace changes to the console over one event stream; the polls it covers stand down while it is live.',
    kind: 'release',
    owner: 'console',
    type: 'boolean',
    defaultValue: true,
    client: true,
    expiresAt: '2027-01-31',
  },
  /**
   * Kill switch for the session terminal's predictive local echo: a key the
   * console can predict (a character typed at the cursor, Backspace, Left,
   * Right) is drawn before the host echoes it, over the grid and never in it,
   * and dropped the moment the host disagrees. Drawn only once the measured
   * keystroke round trip is above 30 ms.
   *
   * Default `true`, like every flag: it is the terminal's intended
   * behaviour, and a wrong guess costs one frame of overlay. Switching it off
   * returns panes to the host's echo at their next mount.
   */
  terminal_typeahead: {
    description: "Draw typed characters in the session terminal before the host's echo arrives.",
    kind: 'ops',
    owner: 'console',
    type: 'boolean',
    defaultValue: true,
    client: true,
    bucketBy: 'user',
  },
  /**
   * The direct terminal path: a session's terminal moves from the relay to a
   * WebRTC data channel between the browser and its host once one connects, and
   * falls back to the relay if it cannot. Read by the console, which offers
   * only while it is on, and by the relay, which offers a direct path only to
   * someone it is on for. On by default, like every flag, and falls back to the
   * relay wherever WebRTC cannot connect; bucketed by person, since it is a
   * per-reader choice of path, not a workspace's product.
   */
  terminal_direct_path: {
    description:
      'Move session terminals to a direct WebRTC channel with their host when one connects.',
    kind: 'release',
    owner: 'console',
    type: 'boolean',
    defaultValue: true,
    client: true,
    bucketBy: 'user',
    expiresAt: '2027-04-30',
  },
  /**
   * A session's device beside its terminal: the simulator or emulator the
   * session's host gives it, its screen streamed into the preview pane on the
   * session's right, taking the reader's taps and keys while the agent drives
   * it through Argent. Read by the console, which offers the pane, and by the
   * relay, which opens a device only for someone it is on for. On by default
   * like every flag; it shows only on a host that offers devices. Bucketed by
   * person, since the pane is a reader's choice.
   */
  session_device_preview: {
    description: "Show a session's simulator or emulator in the preview pane beside its terminal.",
    kind: 'release',
    owner: 'console',
    type: 'boolean',
    defaultValue: true,
    client: true,
    bucketBy: 'user',
    expiresAt: '2027-04-30',
  },
  /**
   * A host's own desktop in the console: the session pane's Desktop tab and a
   * host's Desktop in Settings, through the screen-sharing server its owner
   * shared with `runner desktop on`. Read by the console, which offers both,
   * and by the API, which refuses the ticket and the socket when off.
   */
  host_desktop: {
    description: "Show a host's own desktop, live, in the session pane and in Settings.",
    kind: 'release',
    owner: 'console',
    type: 'boolean',
    defaultValue: true,
    client: true,
    bucketBy: 'user',
    expiresAt: '2027-05-31',
  },
  /**
   * The session pane's Browser tab: a session's dev server, served through the
   * runner's link on a preview domain of the deployment's. Read by the console,
   * which offers the tab, and by the API, which refuses the preview routes and
   * the proxy when off.
   */
  session_browser_preview: {
    description: "Show a session's dev server in the preview pane's Browser tab.",
    kind: 'release',
    owner: 'console',
    type: 'boolean',
    defaultValue: true,
    client: true,
    bucketBy: 'user',
    expiresAt: '2027-04-30',
  },
  /**
   * The chat view of a Claude Code session: beside the terminal, the
   * conversation read off the agent's own transcript, which the host follows
   * while the terminal is attached, drawn as prompts, replies and tool cards.
   * The agent still runs in its terminal; typing in the chat types into it.
   * A proof of concept, on by default like every flag; bucketed by person,
   * since the view is a reader's choice.
   */
  session_chat_view: {
    description:
      "Offer a chat view of a Claude Code session beside its terminal, read off the agent's transcript.",
    kind: 'release',
    owner: 'console',
    type: 'boolean',
    defaultValue: true,
    client: true,
    bucketBy: 'user',
    expiresAt: '2027-04-30',
  },
  /**
   * HTML an agent wrote, in a visual's `html` block: run in a sandboxed frame
   * on the deployment's visuals origin with the network closed. Off, the
   * block shows as a note in the console and the bots' tool refuses it, so a
   * workspace can keep visuals to the typed blocks that run no agent code.
   */
  visual_html: {
    description: "Run the HTML in an agent's visual, in a sandboxed frame on its own origin.",
    kind: 'ops',
    owner: 'console',
    type: 'boolean',
    defaultValue: true,
    client: true,
  },
  /**
   * Dictation in the console: the composer's mic records, the API transcribes
   * on the workspace's ChatGPT sign-in or the deployment's speech key, and the
   * text lands in the field to read before sending. Read by the console, which
   * shows the mic only while it is on, and by `POST /v1/voice/transcriptions`.
   *
   * Default `true`, like every flag: dictation is live in every prose field,
   * and nothing happens without a provider (the mic shows only where one can
   * hear the workspace). The
   * flag is its kill switch: a deployment turns it off through the flag
   * admin API.
   */
  voice_dictation: {
    description: 'Dictate prompts into the console with the microphone.',
    kind: 'ops',
    owner: 'console',
    type: 'boolean',
    defaultValue: true,
    client: true,
    bucketBy: 'user',
  },
  /**
   * The Inbox: one place for what needs you, and the marks a person leaves on
   * its items. Gates the rail item and the `/v1/inbox/marks` routes while it
   * settles.
   */
  inbox: {
    description: 'Show the Inbox: what needs you, one item at a time, with done, low and snooze.',
    kind: 'release',
    owner: 'console',
    type: 'boolean',
    defaultValue: true,
    client: true,
    expiresAt: '2026-12-31',
  },
  /**
   * Artifacts: pages a bot builds and keeps in the workspace. The kill switch
   * for the whole surface: the `publish_artifact` tool, the `/v1/artifacts`
   * routes and the rail item. Whether an HTML artifact runs is `visual_html`'s.
   */
  artifacts: {
    description: 'Let bots publish pages to Artifacts, and show the Artifacts tab.',
    kind: 'ops',
    owner: 'console',
    type: 'boolean',
    defaultValue: true,
    client: true,
  },
  /**
   * Public links to artifacts: the kill switch for sharing a page with anyone
   * who has its address. Off, Share is gone, `share_artifact` refuses, and every
   * link opens nothing until it is back on; the links themselves are kept.
   */
  artifact_sharing: {
    description: 'Let a workspace share an artifact by a public link anyone can open.',
    kind: 'ops',
    owner: 'console',
    type: 'boolean',
    defaultValue: true,
    client: true,
  },
  /**
   * Which loop runs a bot's turns in the API: the provider's agent SDK
   * (`sdk`), or Oppenheimer's own (`own`, `@oppenheimer/backend-engine`).
   * Bots move workspace by workspace, by
   * targeting this flag, while the own loop grows its missing parts
   * (compaction, retries, its own tools); a turn on a Claude subscription's
   * token or on the bot's host stays where it runs whatever this says.
   * Removed once every provider has moved and the SDK path is deleted.
   */
  bot_engine: {
    description: "Run bots' turns on the provider's agent SDK or on Oppenheimer's own loop.",
    kind: 'release',
    owner: 'bots',
    type: 'variant',
    variants: ['sdk', 'own'],
    defaultValue: 'sdk',
    client: false,
    expiresAt: '2027-06-30',
  },
} as const satisfies Record<string, FlagDefinition>;

export type FeatureFlagKey = keyof typeof FEATURE_FLAGS;

type Catalog = typeof FEATURE_FLAGS;

/**
 * Keys of the boolean flags — the only kind that can gate a capability. A
 * variant flag has no "off" arm (its control is a variant like any other), so
 * asking whether one is enabled has no honest answer.
 */
export type BooleanFeatureFlagKey = {
  [K in FeatureFlagKey]: Catalog[K]['type'] extends 'boolean' ? K : never;
}[FeatureFlagKey];

export type ClientFeatureFlagKey = {
  [K in FeatureFlagKey]: Catalog[K]['client'] extends true ? K : never;
}[FeatureFlagKey];

/**
 * The value type of one flag: `boolean` for a boolean flag, the union of its
 * variant names for a multivariate one.
 */
export type FeatureFlagValueOf<K extends FeatureFlagKey> = Catalog[K] extends {
  type: 'variant';
  variants: readonly (infer V extends string)[];
}
  ? V
  : boolean;

/** Every declared key, in catalog order. */
export const FEATURE_FLAG_KEYS = Object.keys(FEATURE_FLAGS) as FeatureFlagKey[];

/** The keys clients may read, in catalog order. */
export const CLIENT_FEATURE_FLAG_KEYS = FEATURE_FLAG_KEYS.filter(
  (key) => (FEATURE_FLAGS[key] as FlagDefinition).client,
) as ClientFeatureFlagKey[];

export function isFeatureFlagKey(key: string): key is FeatureFlagKey {
  return Object.hasOwn(FEATURE_FLAGS, key);
}

/** The definition behind a key, widened so callers can branch on `type`. */
export function getFlagDefinition(key: FeatureFlagKey): FlagDefinition {
  return FEATURE_FLAGS[key] as FlagDefinition;
}

export function isValidFlagValue(definition: FlagDefinition, value: unknown): value is FlagValue {
  if (definition.type === 'boolean') return typeof value === 'boolean';
  return typeof value === 'string' && definition.variants.includes(value);
}
