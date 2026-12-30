import { z } from 'zod';
import {
  BOT_COMPUTER_ENTRIES_MAX,
  BOT_COMPUTER_FILE_MAX_CHARS,
  BOT_COMPUTER_JOBS_MAX,
  BOT_HOME_BUNDLE_MAX_BYTES,
  BOT_TOOL_JSON_MAX_CHARS,
  BOT_TURN_OUTPUT_LINE_MAX_CHARS,
  BOT_TURN_OUTPUT_MAX_LINES,
} from './bot-turn.js';
import {
  ATTACHMENT_CREDIT_WINDOW_BYTES,
  ATTACHMENT_HISTORY_MAX_BYTES,
  CHAT_BATCH_MAX_ENTRIES,
  CHAT_COMMANDS_MAX,
  CHAT_ENTRY_MAX_BYTES,
  CHAT_IMAGE_MAX_BYTES,
  CHAT_IMAGES_IN_FLIGHT_MAX,
  LINK_FRAME_HEADER_BYTES,
  LINK_MAX_FRAME_BYTES,
  RUNNER_LINK_CLOSE_CODES,
  RUNNER_LINK_CLOSE_REASONS,
  RUNNER_LINK_REFUSAL_HEADER,
  RUNNER_LINK_REFUSALS,
} from './link.js';
import {
  COMPUTER_SCREEN_MAX_EDGE,
  COMPUTER_SCREENSHOT_MAX_BYTES,
  eventIdempotencyKeySchema,
  HELLO_CAPABILITIES_MAX,
  HOST_DIAGNOSIS_MAX_FINDINGS,
  HOST_EXEC_OUTPUT_MAX_BYTES,
  HOST_FINDING_MAX_TEXT,
  PROTOCOL_MAX_EVENT_PAYLOAD_BYTES,
  protocolMessageSchema,
  RUNNER_CAPABILITIES,
  TERMINAL_SCREEN_MAX_BYTES,
} from './messages.js';
import {
  SESSION_CHANGES_FILE_PATCH_MAX_BYTES,
  SESSION_CHANGES_MAX_FILES,
  SESSION_CHANGES_PATCH_MAX_BYTES,
} from './session-changes.js';
import { PROTOCOL_VERSION } from './version.js';

// Named here rather than beside the schema in `messages.ts`: a registration is
// a side effect, and one there kept that whole module (every message on the
// link) in the console's first load, which needs only `attach.ts`.
z.globalRegistry.add(eventIdempotencyKeySchema, { id: 'eventIdempotencyKey' });

/**
 * A discriminated union stays `anyOf`, the keyword the released schema and the Go
 * generator read; Zod writes `oneOf`. The discriminator already makes the
 * branches exclusive, so both say the same.
 */
function spellUnionsAsAnyOf({ jsonSchema }: { jsonSchema: z.core.JSONSchema.BaseSchema }): void {
  if (!jsonSchema.oneOf) return;
  jsonSchema.anyOf = jsonSchema.oneOf;
  delete jsonSchema.oneOf;
}

/**
 * Emit the link's JSON Schema from the Zod union.
 *
 * **Build-only** (`./index.ts` says why it is not re-exported): the emitter runs
 * as part of `pnpm --filter @oppenheimer/shared generate`, which writes
 * `protocol-schema/protocol.schema.json`.
 *
 * The artifact is committed because the Go structs are generated from it
 * (`scripts/emit-link-protocol.cjs` → `apps/runner/internal/link/protocol.gen.go`),
 * so a wire change is a reviewable diff.
 *
 * The link's constants ride along under `x-constants`, a vendor keyword JSON
 * Schema ignores: they are part of the contract too, and the Go side is
 * generated from this artifact alone rather than from a second hand-kept list.
 *
 * `io: 'input'` because the schema describes what a peer may **send**: it is what
 * a defaulted field looks like before the default applies. A schema registered
 * with an id — the session snapshot, the ids in `./primitives` — sits once under
 * `$defs` and is `$ref`ed, so a field added to it cannot land in `hello` and miss
 * `heartbeat`; one without an id is written inline. No `unrepresentable` option:
 * the 8 KB event payload cap is `maxLength` on a JSON string and survives the trip.
 */
export function toProtocolJsonSchema(): Record<string, unknown> {
  const emitted = z.toJSONSchema(protocolMessageSchema, {
    target: 'draft-2020-12',
    io: 'input',
    override: spellUnionsAsAnyOf,
  });

  return {
    $id: `https://oppenheimer.dev/schemas/protocol/v${PROTOCOL_VERSION}/protocol.schema.json`,
    title: 'Oppenheimer runner link protocol',
    description:
      'Control messages on the runner link. PTY bytes travel as binary frames and are not described here.',
    ...emitted,
    'x-constants': {
      protocolVersion: PROTOCOL_VERSION,
      closeCodes: RUNNER_LINK_CLOSE_CODES,
      closeReasons: RUNNER_LINK_CLOSE_REASONS,
      refusalHeader: RUNNER_LINK_REFUSAL_HEADER,
      refusals: RUNNER_LINK_REFUSALS,
      frameHeaderBytes: LINK_FRAME_HEADER_BYTES,
      creditWindowBytes: ATTACHMENT_CREDIT_WINDOW_BYTES,
      maxFrameBytes: LINK_MAX_FRAME_BYTES,
      capabilities: RUNNER_CAPABILITIES,
      helloCapabilitiesMax: HELLO_CAPABILITIES_MAX,
      maxEventPayloadBytes: PROTOCOL_MAX_EVENT_PAYLOAD_BYTES,
      chatEntryMaxBytes: CHAT_ENTRY_MAX_BYTES,
      chatImageMaxBytes: CHAT_IMAGE_MAX_BYTES,
      chatImagesInFlightMax: CHAT_IMAGES_IN_FLIGHT_MAX,
      chatBatchMaxEntries: CHAT_BATCH_MAX_ENTRIES,
      chatCommandsMax: CHAT_COMMANDS_MAX,
      hostDiagnosisMaxFindings: HOST_DIAGNOSIS_MAX_FINDINGS,
      hostFindingMaxText: HOST_FINDING_MAX_TEXT,
      execOutputMaxBytes: HOST_EXEC_OUTPUT_MAX_BYTES,
      botTurnOutputMaxLines: BOT_TURN_OUTPUT_MAX_LINES,
      botTurnOutputLineMaxChars: BOT_TURN_OUTPUT_LINE_MAX_CHARS,
      botToolJsonMaxChars: BOT_TOOL_JSON_MAX_CHARS,
      botHomeBundleMaxBytes: BOT_HOME_BUNDLE_MAX_BYTES,
      botComputerEntriesMax: BOT_COMPUTER_ENTRIES_MAX,
      botComputerJobsMax: BOT_COMPUTER_JOBS_MAX,
      botComputerFileMaxChars: BOT_COMPUTER_FILE_MAX_CHARS,
      terminalScreenMaxBytes: TERMINAL_SCREEN_MAX_BYTES,
      attachmentHistoryMaxBytes: ATTACHMENT_HISTORY_MAX_BYTES,
      computerScreenMaxEdge: COMPUTER_SCREEN_MAX_EDGE,
      computerScreenshotMaxBytes: COMPUTER_SCREENSHOT_MAX_BYTES,
      sessionChangesMaxFiles: SESSION_CHANGES_MAX_FILES,
      sessionChangesFilePatchMaxBytes: SESSION_CHANGES_FILE_PATCH_MAX_BYTES,
      sessionChangesPatchMaxBytes: SESSION_CHANGES_PATCH_MAX_BYTES,
    },
  };
}
