/**
 * Write the runner's link vocabulary from the protocol's JSON Schema.
 *
 * `protocol-schema/protocol.schema.json` is the contract: Zod is the source,
 * the Go structs are generated from the artifact — one source, two languages,
 * no hand-written twin. This renders from the artifact's text, not the Zod, so
 * the artifact really is what the runner is built against: the text rendered in
 * the same run, so an artifact edited by hand cannot vouch for a stale Go file.
 * It writes `apps/runner/internal/link/protocol.gen.go`: one struct per message,
 * the type names, and the link's constants from `x-constants`. It runs in
 * `pnpm --filter @oppenheimer/shared generate`, and the result is committed.
 * `link-protocol.spec.ts` fails when the committed file is stale, and the
 * runner's `protocol_test.go` decodes every TypeScript sample strictly into
 * these structs.
 *
 * Two things the schema cannot say are tables here, and the emitter fails
 * rather than guesses when either misses an entry:
 *
 * - the Go width of an integer (`INTEGER_TYPES`): a JSON range does not pick
 *   one, and an attachment id is a `uint32` because the frame header is;
 * - the Go name of an inline object (`NESTED_NAMES`) where the runner already
 *   has one, so the generated names read like the code that uses them.
 *
 * `#/$defs/hostFacts` is not generated: it is the runner's own `Facts` struct,
 * which the schema follows, so it maps onto `hostdomain.Facts` and
 * `protocol_test.go` checks the two agree.
 *
 * The output is gofmt-clean by construction (columns aligned the way gofmt
 * aligns them); `protocol_test.go` holds it to `format.Source`.
 */
const { renderSchema } = require('./emit-protocol-schema.cjs');
const { runnerPath } = require('./emitter.cjs');

const outputPath = runnerPath('link', 'protocol.gen.go');

const HOST_DOMAIN_IMPORT =
  'hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"';

/** Defs the runner owns: mapped onto its type, never generated. */
const EXTERNAL_DEFS = { hostFacts: 'hostdomain.Facts', hostTool: 'hostdomain.Tool' };

/**
 * The Go type of every integer on the wire, by `$defs` name or by
 * `<owner>.<property>` path. An integer the table does not name fails the
 * emitter: a new one is a decision about its width, not a default.
 */
const INTEGER_TYPES = {
  windowIndex: 'int',
  attachmentId: 'uint32',
  githubRepoId: 'int64',
  'hello.protocol.min': 'int',
  'hello.protocol.max': 'int',
  'heartbeat.load.memoryAvailableBytes': 'uint64',
  'hint.retryAfterSeconds': 'int',
  'whatsapp.messages.messages[].voiceSeconds': 'int',
  'whatsapp.send.voice.seconds': 'int',
  'welcome.protocol': 'int',
  'welcome.epoch': 'uint64',
  'attachment.credit.bytes': 'int',
  'device.input.durationMs': 'int',
  'attachment.path.offset': 'uint64',
  'attachment.input.received.bytes': 'int64',
  // A byte offset into a transcript file, as Go's `os` reads one.
  'attachment.chat.before': 'int64',
  'attachment.chat.older.before': 'int64',
  'attachment.chat.image.at': 'int64',
  'attachment.chat.image.index': 'int',
  'attachment.chat.image.data.at': 'int64',
  'attachment.chat.image.data.index': 'int',
  'attachment.history.lines': 'int',
  'transcript.read.after': 'int64',
  'transcript.read.limit': 'int',
  'transcript.page.from': 'int64',
  'transcript.page.next': 'int64',
  'transcript.page.dropped': 'int',
  'session.changes.checkouts[].files[].additions': 'int',
  'session.changes.checkouts[].files[].deletions': 'int',
  'session.changes.checkouts[].omittedFiles': 'int',
  'session.attach.cols': 'int',
  'session.attach.rows': 'int',
  'session.resize.cols': 'int',
  'session.resize.rows': 'int',
  'sessionSnapshot.stateSeconds': 'int',
  'port.listing.ports[].port': 'int',
  'port.open.port': 'int',
  'session.watch.count': 'int',
  'host.exec.timeoutSeconds': 'int',
  'host.exec.result.exitCode': 'int',
  'host.exec.result.durationMs': 'int64',
  'bot.turn.maxSeconds': 'int',
  'bot.turn.output.seq': 'int',
  'bot.turn.ended.exitCode': 'int',
  'bot.turn.ended.outputs': 'int',
  'bot.turn.ended.durationMs': 'int64',
  'bot.home.backup.entries[].bytes': 'int64',
  'bot.job.ended.job.exitCode': 'int',
  'bot.job.ended.job.durationMs': 'int64',
  'bot.computer.view.entries[].bytes': 'int64',
  'bot.computer.view.jobs[].exitCode': 'int',
  'bot.computer.file.bytes': 'int64',
  'terminal.drive.window': 'int',
  'terminal.drive.waitSeconds': 'int',
  'terminal.drive.history': 'int',
  'terminal.screen.waitedMs': 'int64',
  'computer.act.x': 'int',
  'computer.act.y': 'int',
  'computer.act.toX': 'int',
  'computer.act.toY': 'int',
  'computer.act.scrollX': 'int',
  'computer.act.scrollY': 'int',
  'computer.act.seconds': 'int',
  'computer.screen.width': 'int',
  'computer.screen.height': 'int',
  'browser.act.x': 'int',
  'browser.act.y': 'int',
  'browser.act.scrollY': 'int',
  'browser.act.seconds': 'int',
};

/** Inline objects the runner already had a name for; the rest are `<Parent><Field>`. */
const NESTED_NAMES = {
  'bot.computer.view.entries[]': 'BotComputerEntry',
  'bot.computer.view.jobs[]': 'BotComputerJob',
  'hello.protocol': 'Range',
  'heartbeat.load': 'Load',
  'events.append.events[]': 'Event',
  'session.create.launch': 'LaunchOptions',
  'host.settings.preferences': 'HostPreferences',
  'host.diagnosis.findings[]': 'HostFinding',
  'session.create.checkouts[]': 'Checkout',
  'port.listing.ports[]': 'ListedPort',
  'session.changes.checkouts[]': 'CheckoutChanges',
  'session.changes.checkouts[].files[]': 'ChangedFile',
  'whatsapp.messages.messages[]': 'WhatsappInbound',
  'whatsapp.chats.chats[]': 'WhatsappKnownChat',
};

/** Doc comments for the constants, which the schema carries as bare values. */
const CONSTANT_DOCS = {
  protocolVersion: [
    'ProtocolVersion is the one version of the wire this runner speaks: it',
    'advertises it as `hello.protocol.max`.',
  ],
  closeCodes: [
    'The close codes the control plane uses on the link, `4000 + HTTP status`.',
    'CloseUnpaired is terminal: its handshake twin is a 410 carrying',
    'RefusalHeader: RefusalUnpaired — see ErrUnpaired.',
  ],
  closeReasons: [
    'The reasons a close may carry on top of its code. CloseReasonWipe, on',
    'CloseUnpaired, asks the runner to close every session too — see ErrWipe.',
  ],
  refusal: [
    "RefusalHeader and its values mark the control plane's own refusal at the",
    'handshake. A bare 410 is not trusted — any proxy in front of the control',
    'plane can answer one — and a host that took a stranger\'s as "unpaired"',
    'would stop dialling for good.',
  ],
  frameHeaderBytes: [
    'FrameHeader is the 4-byte big-endian attachment id every binary frame on',
    'the link starts with.',
  ],
  creditWindowBytes: [
    'CreditWindow is 256 KB: the bytes an attachment may have in flight',
    'before its PTY reads pause. A runaway build stalls its own pane, never the',
    'link.',
  ],
  maxFrameBytes: [
    'MaxFrameBytes is the largest frame either peer puts on the link: the',
    'control plane closes a link that sends a bigger one with 1009, so the',
    'runner reads no bigger one and never sends one.',
  ],
  capabilities: [
    'The hello capabilities: commands a runner takes beyond its protocol',
    "version's baseline.",
  ],
  helloCapabilitiesMax: [
    'HelloCapabilitiesMax is the most capabilities one `hello` may name: the',
    'control plane refuses a hello naming more, and the host never links.',
  ],
  maxEventPayloadBytes: [
    "MaxEventPayloadBytes caps an event's JSON payload string, because an event",
    'never carries pane text.',
  ],
  chatEntryMaxBytes: [
    'ChatEntryMaxBytes is the largest transcript entry `attachment.chat`',
    'carries; the runner compacts each line first and drops one still bigger.',
  ],
  chatImageMaxBytes: [
    'ChatImageMaxBytes is the largest picture `attachment.chat.image.data`',
    'carries, as base64: the runner makes its preview to fit.',
  ],
  chatImagesInFlightMax: [
    "ChatImagesInFlightMax is how many of a chat's images the relay lets one",
    'browser wait on at a time.',
  ],
  chatBatchMaxEntries: ['ChatBatchMaxEntries is the most entries one `attachment.chat` holds.'],
  chatCommandsMax: ['ChatCommandsMax is the most slash commands one `attachment.chat` names.'],
  execOutputMaxBytes: [
    'ExecOutputMaxBytes is how many bytes of each stream `host.exec.result`',
    'keeps: the last ones.',
  ],
  hostDiagnosisMaxFindings: [
    'HostDiagnosisMaxFindings is the most findings one `host.diagnosis` carries.',
  ],
  hostFindingMaxText: ['HostFindingMaxText is the longest sentence of a finding, in UTF-16 units.'],
  botToolJsonMaxChars: [
    'BotToolJSONMaxChars is the most UTF-16 units of JSON a `bot.tool.call` carries as its arguments.',
  ],
  botHomeBundleMaxBytes: [
    'BotHomeBundleMaxBytes is the largest bundle of a home the runner uploads',
    'for moving it, and the largest it restores.',
  ],
  botComputerEntriesMax: ['BotComputerEntriesMax is the most entries `bot.computer.view` lists.'],
  botComputerJobsMax: [
    'BotComputerJobsMax is the most jobs `bot.computer.view` lists, newest first.',
  ],
  botComputerFileMaxChars: [
    'BotComputerFileMaxChars is the most UTF-16 units of text `bot.computer.file` carries:',
    "the start of a file, the end of a job's log.",
  ],
  botTurnOutputMaxLines: ['BotTurnOutputMaxLines is the most lines one `bot.turn.output` carries.'],
  botTurnOutputLineMaxChars: [
    'BotTurnOutputLineMaxChars is the longest line `bot.turn.output` carries:',
    'one stream-json event; the runner drops a longer one whole.',
  ],
  terminalScreenMaxBytes: [
    'TerminalScreenMaxBytes is how much of a captured screen `terminal.screen`',
    'carries: the last bytes.',
  ],
  attachmentHistoryMaxBytes: [
    'AttachmentHistoryMaxBytes is how much of a pane `attachment.history.page`',
    'carries, as JSON-encoded on the link: its newest whole lines.',
  ],
  sessionChanges: [
    'The bounds of one `session.changes`: the files one checkout names, the',
    "bytes one file's patch carries, and the bytes the patches of one answer",
    'add up to. Past them a file keeps its counts and loses its patch, and the',
    'files past the first are counted and left out.',
  ],
  computerScreenMaxEdge: [
    'ComputerScreenMaxEdge is the long edge, in pixels, of the image',
    '`computer.screen` carries; `computer.act` points in that image.',
  ],
  computerScreenshotMaxBytes: [
    'ComputerScreenshotMaxBytes is the largest image `computer.screen`',
    'carries, before base64.',
  ],
};

/** `session.window.open` → `SessionWindowOpen`, `HELLO_EXPECTED` → `HelloExpected`. */
function pascal(value) {
  return value
    .split(/[._-]/)
    .filter(Boolean)
    .map((word) =>
      word === word.toUpperCase()
        ? word[0] + word.slice(1).toLowerCase()
        : word[0].toUpperCase() + word.slice(1),
    )
    .join('');
}

/** A JSON key as a Go field name, with Go's initialisms: `sessionId` → `SessionID`. */
function fieldName(key) {
  return (key[0].toUpperCase() + key.slice(1))
    .replace(/Id(?=[A-Z]|$)/g, 'ID')
    .replace(/Url(?=[A-Z]|$)/g, 'URL');
}

/** gofmt's tabwriter: each column padded to the widest cell of its section. */
function aligned(rows, indent) {
  const widths = [];
  for (const row of rows) {
    row.forEach((cell, i) => {
      if (i < row.length - 1) widths[i] = Math.max(widths[i] ?? 0, cell.length);
    });
  }
  return rows.map(
    (row) =>
      indent + row.map((cell, i) => (i < row.length - 1 ? cell.padEnd(widths[i]) : cell)).join(' '),
  );
}

function comment(lines, indent = '') {
  return lines.map((line) => `${indent}// ${line}`);
}

function build(schema) {
  const defs = schema.$defs ?? {};
  const structs = []; // { name, doc, fields: [{ name, type, tag, doc }] }
  const names = new Set();
  const emittedDefs = new Set();
  let usesTime = false;
  let usesHost = false;

  function claim(name, path) {
    if (names.has(name)) throw new Error(`two structs would be named ${name} (at ${path})`);
    names.add(name);
  }

  function integerType(path, defName) {
    const type = INTEGER_TYPES[defName ?? path];
    if (!type) {
      throw new Error(
        `no Go width for the integer at ${defName ? `#/$defs/${defName}` : path}; add it to INTEGER_TYPES`,
      );
    }
    return type;
  }

  function refType(ref) {
    const defName = ref.replace('#/$defs/', '');
    if (EXTERNAL_DEFS[defName]) {
      usesHost = true;
      return EXTERNAL_DEFS[defName];
    }
    const def = defs[defName];
    if (!def) throw new Error(`unknown $ref ${ref}`);
    if (def.type === 'object') {
      const name = pascal(defName);
      if (!emittedDefs.has(defName)) {
        emittedDefs.add(defName);
        pendingDefs.push([defName, name, def]);
      }
      return name;
    }
    return typeOf(def, defName, undefined, defName);
  }

  /** The Go type of a schema at `path`; `parent` names an inline object's struct. */
  function typeOf(node, path, parent, defName) {
    if (node.$ref) return refType(node.$ref);
    if (node.anyOf) {
      const others = node.anyOf.filter((branch) => branch.type !== 'null');
      if (others.length !== 1 || others.length === node.anyOf.length) {
        throw new Error(`unsupported anyOf at ${path}: only "X or null" maps onto Go`);
      }
      return `*${typeOf(others[0], path, parent, defName)}`;
    }
    switch (node.type) {
      case 'string':
        if (node.format === 'date-time') {
          usesTime = true;
          return 'time.Time';
        }
        return 'string';
      case 'boolean':
        return 'bool';
      case 'number':
        return 'float64';
      case 'integer':
        return integerType(path, defName);
      case 'array':
        return `[]${typeOf(node.items, `${path}[]`, parent)}`;
      case 'object': {
        const [owner, field] = parent;
        const name = NESTED_NAMES[path] ?? owner + fieldName(field);
        addStruct(name, [`${name} is ${owner}.${fieldName(field)}.`], node, path);
        return name;
      }
      default:
        throw new Error(`unsupported schema at ${path}: ${JSON.stringify(node)}`);
    }
  }

  const pendingDefs = [];

  function addStruct(name, doc, node, path) {
    claim(name, path);
    const struct = { name, doc: node.description ? [node.description] : doc, fields: [] };
    structs.push(struct);
    const required = new Set(node.required ?? []);
    for (const [key, property] of Object.entries(node.properties ?? {})) {
      let type = typeOf(property, `${path}.${key}`, [name, key]);
      const optional = !required.has(key);
      // A defaulted field is always sent, as Zod's own output always has it:
      // `hello.capabilities` is `[]`, never absent, and `acceptUnpushedWork`
      // is `false`.
      const omit = optional && property.default === undefined;
      if (omit && (type === 'time.Time' || structs.some((s) => s.name === type))) {
        type = `*${type}`; // omitempty never omits a struct value
      }
      struct.fields.push({
        name: fieldName(key),
        type,
        tag: `\`json:"${key}${omit ? ',omitempty' : ''}"\``,
        doc: property.description,
      });
    }
  }

  const messages = schema.anyOf.map((branch) => {
    const type = branch.properties?.type?.const;
    if (typeof type !== 'string') throw new Error('a message branch has no `type` const');
    return { type, name: pascal(type), branch };
  });
  for (const { type, name, branch } of messages) {
    addStruct(name, [`${name} is the \`${type}\` message.`], branch, type);
  }
  while (pendingDefs.length > 0) {
    const [defName, name, def] = pendingDefs.shift();
    addStruct(name, [`${name} is \`#/$defs/${defName}\`.`], def, defName);
  }

  return { messages, structs, usesTime, usesHost };
}

function renderStruct({ name, doc, fields }) {
  const lines = [...comment(doc), `type ${name} struct {`];
  // A comment line ends gofmt's alignment section, so align between them.
  let section = [];
  const flush = () => {
    lines.push(...aligned(section, '\t'));
    section = [];
  };
  for (const field of fields) {
    if (field.doc) {
      flush();
      lines.push(...comment([field.doc], '\t'));
    }
    section.push([field.name, field.type, field.tag]);
  }
  flush();
  lines.push('}');
  return lines;
}

function constGroup(rows) {
  return [
    'const (',
    ...aligned(
      rows.map(([name, value]) => [name, `= ${value}`]),
      '\t',
    ),
    ')',
  ];
}

function render(schema = JSON.parse(renderSchema())) {
  const constants = schema['x-constants'];
  if (!constants) throw new Error('the schema carries no x-constants; rebuild @oppenheimer/shared');
  const { messages, structs, usesTime, usesHost } = build(schema);

  const imports = [];
  if (usesTime) imports.push('\t"time"');
  if (usesTime && usesHost) imports.push('');
  if (usesHost) imports.push(`\t${HOST_DOMAIN_IMPORT}`);

  const lines = [
    '// Code generated by packages/shared/scripts/emit-link-protocol.cjs from',
    '// packages/shared/protocol-schema/protocol.schema.json; DO NOT EDIT.',
    '',
    'package link',
    '',
  ];
  if (imports.length > 0) lines.push('import (', ...imports, ')', '');

  lines.push(
    ...comment(CONSTANT_DOCS.protocolVersion),
    `const ProtocolVersion = ${constants.protocolVersion}`,
    '',
    ...comment(CONSTANT_DOCS.closeCodes),
    ...constGroup(
      Object.entries(constants.closeCodes).map(([key, code]) => [`Close${pascal(key)}`, code]),
    ),
    '',
    ...comment(CONSTANT_DOCS.closeReasons),
    ...constGroup(
      Object.entries(constants.closeReasons).map(([key, value]) => [
        `CloseReason${pascal(key)}`,
        JSON.stringify(value),
      ]),
    ),
    '',
    ...comment(CONSTANT_DOCS.refusal),
    ...constGroup([
      ['RefusalHeader', JSON.stringify(constants.refusalHeader)],
      ...Object.entries(constants.refusals).map(([key, value]) => [
        `Refusal${pascal(key)}`,
        JSON.stringify(value),
      ]),
    ]),
    '',
    ...comment(CONSTANT_DOCS.frameHeaderBytes),
    `const FrameHeader = ${constants.frameHeaderBytes}`,
    '',
    ...comment(CONSTANT_DOCS.creditWindowBytes),
    `const CreditWindow = ${constants.creditWindowBytes}`,
    '',
    ...comment(CONSTANT_DOCS.maxFrameBytes),
    `const MaxFrameBytes = ${constants.maxFrameBytes}`,
    '',
    ...comment(CONSTANT_DOCS.helloCapabilitiesMax),
    `const HelloCapabilitiesMax = ${constants.helloCapabilitiesMax}`,
    '',
    ...comment(CONSTANT_DOCS.maxEventPayloadBytes),
    `const MaxEventPayloadBytes = ${constants.maxEventPayloadBytes}`,
    '',
    ...comment(CONSTANT_DOCS.chatEntryMaxBytes),
    `const ChatEntryMaxBytes = ${constants.chatEntryMaxBytes}`,
    '',
    ...comment(CONSTANT_DOCS.chatImageMaxBytes),
    `const ChatImageMaxBytes = ${constants.chatImageMaxBytes}`,
    '',
    ...comment(CONSTANT_DOCS.chatImagesInFlightMax),
    `const ChatImagesInFlightMax = ${constants.chatImagesInFlightMax}`,
    '',
    ...comment(CONSTANT_DOCS.chatBatchMaxEntries),
    `const ChatBatchMaxEntries = ${constants.chatBatchMaxEntries}`,
    '',
    ...comment(CONSTANT_DOCS.chatCommandsMax),
    `const ChatCommandsMax = ${constants.chatCommandsMax}`,
    '',
    ...comment(CONSTANT_DOCS.hostDiagnosisMaxFindings),
    `const HostDiagnosisMaxFindings = ${constants.hostDiagnosisMaxFindings}`,
    '',
    ...comment(CONSTANT_DOCS.hostFindingMaxText),
    `const HostFindingMaxText = ${constants.hostFindingMaxText}`,
    '',
    ...comment(CONSTANT_DOCS.execOutputMaxBytes),
    `const ExecOutputMaxBytes = ${constants.execOutputMaxBytes}`,
    '',
    ...comment(CONSTANT_DOCS.botTurnOutputMaxLines),
    `const BotTurnOutputMaxLines = ${constants.botTurnOutputMaxLines}`,
    '',
    ...comment(CONSTANT_DOCS.botTurnOutputLineMaxChars),
    `const BotTurnOutputLineMaxChars = ${constants.botTurnOutputLineMaxChars}`,
    '',
    ...comment(CONSTANT_DOCS.botToolJsonMaxChars),
    `const BotToolJSONMaxChars = ${constants.botToolJsonMaxChars}`,
    '',
    ...comment(CONSTANT_DOCS.botHomeBundleMaxBytes),
    `const BotHomeBundleMaxBytes = ${constants.botHomeBundleMaxBytes}`,
    '',
    ...comment(CONSTANT_DOCS.botComputerEntriesMax),
    `const BotComputerEntriesMax = ${constants.botComputerEntriesMax}`,
    '',
    ...comment(CONSTANT_DOCS.botComputerJobsMax),
    `const BotComputerJobsMax = ${constants.botComputerJobsMax}`,
    '',
    ...comment(CONSTANT_DOCS.botComputerFileMaxChars),
    `const BotComputerFileMaxChars = ${constants.botComputerFileMaxChars}`,
    '',
    ...comment(CONSTANT_DOCS.terminalScreenMaxBytes),
    `const TerminalScreenMaxBytes = ${constants.terminalScreenMaxBytes}`,
    '',
    ...comment(CONSTANT_DOCS.attachmentHistoryMaxBytes),
    `const AttachmentHistoryMaxBytes = ${constants.attachmentHistoryMaxBytes}`,
    '',
    ...comment(CONSTANT_DOCS.sessionChanges),
    ...constGroup([
      ['SessionChangesMaxFiles', constants.sessionChangesMaxFiles],
      ['SessionChangesFilePatchMaxBytes', constants.sessionChangesFilePatchMaxBytes],
      ['SessionChangesPatchMaxBytes', constants.sessionChangesPatchMaxBytes],
    ]),
    '',
    ...comment(CONSTANT_DOCS.computerScreenMaxEdge),
    `const ComputerScreenMaxEdge = ${constants.computerScreenMaxEdge}`,
    '',
    ...comment(CONSTANT_DOCS.computerScreenshotMaxBytes),
    `const ComputerScreenshotMaxBytes = ${constants.computerScreenshotMaxBytes}`,
    '',
    ...comment(CONSTANT_DOCS.capabilities),
    ...constGroup(
      constants.capabilities.map((capability) => [
        `Capability${pascal(capability)}`,
        JSON.stringify(capability),
      ]),
    ),
    '',
    '// The `type` of every message on the link.',
    ...constGroup(messages.map(({ type, name }) => [`Type${name}`, JSON.stringify(type)])),
    '',
    "// MessageTypes is every message type on the link, in the schema's order.",
    'var MessageTypes = []string{',
    ...messages.map(({ name }) => `\tType${name},`),
    '}',
    '',
    '// NewMessage returns a pointer to a new struct for a message type, and false',
    '// for a type this runner does not know.',
    'func NewMessage(messageType string) (any, bool) {',
    '\tswitch messageType {',
    ...messages.flatMap(({ name }) => [`\tcase Type${name}:`, `\t\treturn new(${name}), true`]),
    '\t}',
    '\treturn nil, false',
    '}',
    '',
  );
  const messageNames = new Set(messages.map(({ name }) => name));
  for (const struct of structs) {
    lines.push(...renderStruct(struct), '');
    if (messageNames.has(struct.name)) {
      lines.push(
        '// MessageType implements Body.',
        `func (${struct.name}) MessageType() string { return Type${struct.name} }`,
        '',
      );
    }
  }
  return lines.join('\n');
}

const outputs = () => [[outputPath, render()]];

module.exports = { outputs, render, outputPath, INTEGER_TYPES };
