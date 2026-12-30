/**
 * What both tiers need to drive a session's agent the way a person would, with
 * no schema behind it: the keys that answer its pickers and dialogs.
 */
// What names one occurrence of a session waiting on a person, for the Inbox
// and the Chrome extension alike.

// How the folder picker writes a host's paths: `~/…` under its home.
export * from './folder-path.js';
export * from './occurrence-keys.js';
export * from './permission-keys.js';
export * from './question-keys.js';
export type {
  ChatAnswer,
  CheckedPicker,
  KeyedQuestion,
  QuestionPicker,
} from './question-picker.js';
// What a client of the API (`opp`, the MCP server) builds a launch from and
// decides a wait by.
export * from './session-launch.js';
export * from './session-wait.js';
// How wide a text is on a terminal, for what reads a dialog off one.
export { cellsOf } from './terminal-cells.js';
