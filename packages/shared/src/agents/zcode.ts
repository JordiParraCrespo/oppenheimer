/**
 * Z.ai's ZCode (`zai-org/ZCode`, Apache 2.0), whose terminal binary is
 * `zcode`. Everything below is read off the CLI's source at 4.0.0 (CLI
 * 0.18.0): `apps/zcode-cli/packages/cli/src/arguments.ts` and `run.ts`, its
 * built-in provider catalog (`config/provider/zcode-builtin.json`), and its
 * usage guide (`docs/usage/02-cli-reference.md`, `05-permissions.md`,
 * `06-sessions.md`, `03-config.md`). What the chat types was watched live.
 */
import type { CodingAgentDefinition } from './definition.js';
import { levels } from './effort-levels.js';
import { TYPED_INPUT } from './typed-input.js';

const GLM_LEVELS = ['low', 'high', 'max'] as const;

export const ZCODE_AGENT: CodingAgentDefinition = Object.freeze({
  id: 'zcode',
  label: 'ZCode',
  // Bare `zcode` is the TUI: `run.ts` routes no positional to `tui`.
  command: 'zcode',
  // TYPED_INPUT, and Ctrl+U first: ZCode's TUI empties its draft on it
  // (`app-keyboard.ts`), where Ctrl+C would count towards quitting.
  // 100 ms: it empties the draft on its next render.
  input: Object.freeze({ ...TYPED_INPUT, clear: Object.freeze({ keys: '\u0015', settleMs: 100 }) }),
  // No `transcriptLocation`. ZCode keeps its sessions in one SQLite database
  // (`~/.zcode/cli/db/db.sqlite`), not a file per conversation, and its guide
  // warns against depending on the schema. No `configDirEnv`: nothing the
  // guide names moves the login without also moving the sessions.
  //
  // The models ZCode's own plans serve, read off its built-in provider
  // catalog, which ZCode refreshes from its CDN: revision 48, the one ZCode
  // 4.0.0 downloaded in November 2026 (revision 44 ships in its source,
  // `config/provider/zcode-builtin.json`, without GLM-5.4). The Z.ai and
  // BigModel Coding Plans, team included, list GLM-5.4, GLM-5.3 and
  // GLM-5.3-Flash; the Start plans GLM-5.4, GLM-5.3-Flash, GLM-5.2 and
  // GLM-5-Turbo; the off-peak and high-speed ones GLM-5.3 and GLM-5.3-Flash.
  // GLM-5.4 is the default, the first every plan but those two lists. Turbo
  // is left out: its only levels are `disabled` and `enabled`, which are no
  // effort level here.
  //
  // ZCode has no `--model` (its CLI reference lists it among the flags it
  // does not take), so the choice reaches it through `launch.modelFile`.
  // Each row's levels are its `reasoningLevel` values in that catalog's
  // `modelRules` (GLM-5.2's `disabled` has no name here), and the default is
  // the last of them, which is the one ZCode picks unasked
  // (`provider-registry-selection.ts`).
  models: Object.freeze([
    Object.freeze({
      id: 'GLM-5.4',
      label: 'GLM-5.4',
      default: true as const,
      effort: levels(GLM_LEVELS, 'max'),
    }),
    Object.freeze({ id: 'GLM-5.3', label: 'GLM-5.3', effort: levels(GLM_LEVELS, 'max') }),
    Object.freeze({
      id: 'GLM-5.3-Flash',
      label: 'GLM-5.3 Flash',
      effort: levels(GLM_LEVELS, 'max'),
    }),
    Object.freeze({ id: 'GLM-5.2', label: 'GLM-5.2', effort: levels(['high', 'max'], 'max') }),
  ]),
  launch: Object.freeze({
    // The model and its level go in ZCode's own settings, the
    // `defaultModelSelection` of `~/.zcode/v2/provider_config.json` that every
    // new ZCode starts from (`03-config.md`, `provider-config-file-codec.ts`).
    modelFile: 'zcode' as const,
    // No `conversation`. `--continue` exits with "No resumable session
    // found" before the TUI starts when ZCode saved nothing in the folder
    // (`resume.ts`), which a session restarted before its first message
    // would hit, and `--resume <id>` takes an id the runner cannot learn from
    // the TUI. A restart opens a fresh ZCode; the earlier conversation stays
    // in ZCode's own session list.
    //
    // `--mode build|edit|plan|yolo|guarded`, which the TUI takes as well as
    // `--prompt` does. `build` asks before writes and side effects, `edit`
    // lets workspace edits through and asks for the rest, `yolo` asks for
    // nothing ordinary. `guarded` still asks before dangerous commands, so it
    // is not Full access.
    permission: Object.freeze({
      ask: Object.freeze({ argv: Object.freeze(['--mode', 'build']), env: Object.freeze({}) }),
      auto: Object.freeze({ argv: Object.freeze(['--mode', 'edit']), env: Object.freeze({}) }),
      full: Object.freeze({ argv: Object.freeze(['--mode', 'yolo']), env: Object.freeze({}) }),
    }),
    // No `prompt`. The TUI takes no first task on the command line (a
    // positional is a subcommand, and `--prompt` is the headless turn that
    // answers and exits), so the person types the first one.
  }),
});
