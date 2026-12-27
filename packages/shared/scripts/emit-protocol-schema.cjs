/**
 * Write `protocol-schema/protocol.schema.json` from the Zod union, and
 * `protocol-schema/samples.json` from `src/protocol/samples.ts`.
 *
 * This runs in `pnpm --filter @oppenheimer/shared generate`, with the Go structs
 * generated from it (`emit-link-protocol.cjs`). A copy left stale fails
 * `check:generated` and the specs in `src/protocol/__tests__/`. The samples are the TypeScript tests' one message of every type; the
 * runner's `internal/link/protocol_test.go` decodes each strictly into the
 * generated structs, which is what catches a Zod field Go never learnt about.
 *
 * The output is plain, stable `JSON.stringify(…, null, 2)`. It is deliberately
 * not run through a formatter — the committed contract should not be a function
 * of which formatter version the developer happens to have — and
 * `protocol-schema/` is excluded in `biome.json` for the same reason.
 */
const { join } = require('node:path');

const { toProtocolJsonSchema } = require('../dist/protocol/json-schema.js');
const { SAMPLES } = require('../dist/protocol/samples.js');

const outputPath = join(__dirname, '..', 'protocol-schema', 'protocol.schema.json');
const samplesPath = join(__dirname, '..', 'protocol-schema', 'samples.json');

const renderSchema = () => `${JSON.stringify(toProtocolJsonSchema(), null, 2)}\n`;
const renderSamples = () => `${JSON.stringify(SAMPLES, null, 2)}\n`;

const outputs = () => [
  [outputPath, renderSchema()],
  [samplesPath, renderSamples()],
];

module.exports = { outputs, renderSchema, renderSamples, outputPath, samplesPath };
