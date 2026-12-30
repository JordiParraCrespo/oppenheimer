import { URLSearchParams } from 'node:url';
import { positionOf, positionsQuotedBy } from './stack-frames';

/**
 * What never leaves the API in an error report. The event is scrubbed in
 * `beforeSend`, after every integration has added to it, so nothing an
 * integration attaches gets past this.
 *
 * - Messages: an exception's, the event's own and a breadcrumb's. A message can
 *   quote a prompt, a provider's answer or a key, and no pattern tells those
 *   from any other text, so none is sent. The type, the stack, the tags and the
 *   ids that find the message (in the log, on the job or the turn) stay.
 * - Credentials: the `Authorization`, `Cookie` and API-key headers, any
 *   query parameter or extra whose name says it holds a secret, and the
 *   token in a path that is itself the credential (`/cloud-files/{token}`).
 * - Free text in an extra or a breadcrumb's data: only numbers, booleans, ids,
 *   HTTP methods and scrubbed URLs are kept.
 * - Bodies: a request body can hold a prompt, a message, a terminal's input or
 *   a pasted key; the route and the correlation id are enough to find it.
 * - The user is reduced to an id: no email, name or IP.
 */

const SECRET_HEADERS = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'proxy-authorization',
  'x-api-key',
  'x-runner-token',
  'x-hub-signature',
  'x-hub-signature-256',
  'sentry-hook-signature',
]);

/** A key whose value is a secret by its name: `token`, `apiKey`, `client_secret`, `password`, `code`… */
const SECRET_KEY =
  /token|secret|password|passwd|api[-_]?key|authorization|cookie|ticket|^code$|^state$|signature|dsn/i;

/**
 * Paths whose last segment is a bearer credential: a public route that takes
 * no other proof. A new one is added here, with a case in the spec. The
 * route's own template (`/cloud-files/:token`) is left as it is.
 */
const CREDENTIAL_PATHS = [/(\/cloud-files\/)(?!:)[^/?#]+/g];

/** A key whose text names a thing rather than says something: `jobId`, `session_id`, `http.method`. */
const PLAIN_KEY = /^id$|Id$|_id$|^(?:http\.(?:request\.)?)?method$/;

/** A trace attribute that holds a URL, and one that holds a query or a fragment alone. */
const URL_ATTRIBUTE = /^(?:url|http\.url|url\.full|url\.path|http\.target)$/;
const QUERY_ATTRIBUTE = /^(?:http|url)\.(?:query|fragment)$/;

/** A database span's statement. SQL carries placeholders; a Redis command carries its arguments. */
const STATEMENT_ATTRIBUTE = /^db\.(?:statement|query\.text)$/;

/** A trace attribute that holds a request's header or the address it came from. */
const CALLER_ATTRIBUTE =
  /^http\.request\.header\.|^(?:http\.client_ip|client\.address|net\.peer\.ip)$/;

/** Where a real frame's code is: an absolute path, or one of Node's own modules. */
const FRAME_FILE = /^(?:node:|\/|[A-Za-z]:[\\/])/;

export const REDACTED = '[redacted]';

interface StackFrame {
  filename?: string;
  lineno?: number;
  colno?: number;
}

interface TraceData {
  description?: string;
  data?: Record<string, unknown>;
}

/** The fields of a Sentry event this touches; the rest passes through as it is. */
export interface ScrubbableEvent {
  request?: {
    headers?: Record<string, string>;
    cookies?: unknown;
    data?: unknown;
    query_string?: unknown;
    url?: string;
  };
  user?: { id?: string | number };
  extra?: Record<string, unknown>;
  message?: string;
  transaction?: string;
  logentry?: unknown;
  exception?: { values?: { value?: string; stacktrace?: { frames?: StackFrame[] } }[] };
  breadcrumbs?: { category?: string; message?: string; data?: Record<string, unknown> }[];
  contexts?: { trace?: TraceData; node_system_error?: Record<string, unknown> };
  spans?: TraceData[];
}

export function scrubEvent<T extends ScrubbableEvent>(event: T): T {
  scrubMessages(event);
  if (event.transaction) event.transaction = scrubPath(event.transaction);
  if (event.request) {
    const request = event.request;
    if (request.headers) request.headers = scrubHeaders(request.headers);
    delete request.cookies;
    if (request.data !== undefined) request.data = REDACTED;
    if (typeof request.query_string === 'string') {
      request.query_string = scrubQuery(request.query_string);
    } else if (request.query_string !== undefined) {
      request.query_string = REDACTED;
    }
    if (request.url) request.url = scrubUrl(request.url);
  }
  if (event.user) {
    event.user = event.user.id === undefined ? {} : { id: event.user.id };
  }
  if (event.extra) event.extra = scrubRecord(event.extra);
  if (event.breadcrumbs) {
    // A console line is nothing but text.
    event.breadcrumbs = event.breadcrumbs.filter((crumb) => crumb.category !== 'console');
    for (const crumb of event.breadcrumbs) {
      if (crumb.message) crumb.message = REDACTED;
      if (crumb.data) crumb.data = scrubRecord(crumb.data);
    }
  }
  if (event.contexts?.node_system_error) {
    // The SDK copies every field of the error here, a failed spawn's arguments included.
    const { errno, code, syscall } = event.contexts.node_system_error;
    event.contexts.node_system_error = { errno, code, syscall };
  }
  if (event.contexts?.trace) scrubTrace(event.contexts.trace);
  for (const span of event.spans ?? []) scrubTrace(span);
  return event;
}

function scrubMessages(event: ScrubbableEvent): void {
  const exceptions = event.exception?.values ?? [];
  // Read off the event, not the error: the SDK also reports a thrown string and an error held in an object.
  // It copies a message as it is, so one that is no string is made one.
  const quoted = positionsQuotedBy(exceptions.map(({ value }) => String(value ?? '')));
  if (event.message) event.message = REDACTED;
  delete event.logentry;
  for (const exception of exceptions) {
    if (exception.value) exception.value = REDACTED;
    const stacktrace = exception.stacktrace;
    if (stacktrace?.frames) {
      stacktrace.frames = stacktrace.frames.filter((frame) => isCodeFrame(frame, quoted));
    }
  }
}

/** Whether a frame points at code, and at none that a message quotes. */
function isCodeFrame(
  { filename, lineno, colno }: StackFrame,
  quoted: ReadonlySet<string>,
): boolean {
  return (
    lineno !== undefined &&
    colno !== undefined &&
    filename !== undefined &&
    FRAME_FILE.test(filename) &&
    !quoted.has(positionOf(lineno, colno))
  );
}

/**
 * A span's name, its URLs and its Redis command; the rest of what the tracing
 * integrations set is their own. A queue adds a job with a script, whose
 * arguments are the job's data: only the command's name is kept.
 */
function scrubTrace(trace: TraceData): void {
  if (trace.description) trace.description = scrubPath(trace.description);
  if (!trace.data) return;
  const redis = [trace.data['db.system'], trace.data['db.system.name']].includes('redis');
  for (const [key, value] of Object.entries(trace.data)) {
    if (CALLER_ATTRIBUTE.test(key)) trace.data[key] = REDACTED;
    if (typeof value !== 'string') continue;
    if (redis && STATEMENT_ATTRIBUTE.test(key)) trace.data[key] = value.split(' ', 1)[0];
    if (URL_ATTRIBUTE.test(key)) trace.data[key] = scrubPath(value.split(/[?#]/, 1)[0] ?? '');
    else if (QUERY_ATTRIBUTE.test(key)) trace.data[key] = REDACTED;
  }
}

export function scrubHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    out[name] = SECRET_HEADERS.has(name.toLowerCase()) ? REDACTED : value;
  }
  return out;
}

export function scrubQuery(query: string): string {
  if (!query) return query;
  const params = new URLSearchParams(query.startsWith('?') ? query.slice(1) : query);
  for (const key of [...params.keys()]) {
    if (SECRET_KEY.test(key)) params.set(key, REDACTED);
  }
  return params.toString();
}

function scrubUrl(url: string): string {
  const at = url.indexOf('?');
  if (at === -1) return scrubPath(url);
  return `${scrubPath(url.slice(0, at))}?${scrubQuery(url.slice(at + 1))}`;
}

function scrubPath(path: string): string {
  return CREDENTIAL_PATHS.reduce(
    (scrubbed, pattern) => scrubbed.replace(pattern, `$1${REDACTED}`),
    path,
  );
}

function scrubRecord(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [key, scrubValue(key, value)]),
  );
}

function scrubValue(key: string, value: unknown): unknown {
  if (SECRET_KEY.test(key)) return REDACTED;
  if (value === null || value === undefined) return value;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value !== 'string') return REDACTED;
  if (key === 'url') return scrubUrl(value);
  return PLAIN_KEY.test(key) ? value : REDACTED;
}
