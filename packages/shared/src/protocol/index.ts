/**
 * The wire, and only the wire.
 *
 * `./json-schema` is deliberately absent: `toProtocolJsonSchema` exists for the
 * generator that writes `protocol-schema/protocol.schema.json`, and the script
 * imports it directly (`dist/protocol/json-schema.js`). Re-exporting it here
 * would drag `z.toJSONSchema` into every runtime peer that only needs to parse a
 * message.
 */
export * from './attach.js';
export * from './bot-turn.js';
export * from './chat-command.js';
export * from './chat-image.js';
export * from './cloud-reply.js';
export * from './desktop.js';
export * from './devices.js';
export * from './folder-names.js';
export * from './free-text.js';
export * from './hint.js';
export * from './host-preferences.js';
export * from './link.js';
export * from './messages.js';
export * from './ports.js';
export * from './primitives.js';
export * from './runner-files.js';
export * from './session-changes.js';
export * from './session-file.js';
export * from './session-step.js';
export * from './shared-files.js';
export * from './telegram.js';
export * from './terminal-input.js';
export * from './transcript.js';
export * from './turn-event.js';
export * from './usage-report.js';
export * from './version.js';
export * from './whatsapp.js';
