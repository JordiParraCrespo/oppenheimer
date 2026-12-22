/** The most characters of a fault's own message one log field holds. */
const LOGGED_ERROR_MAX = 500;

/** The most characters of a stack one log line holds: some forty frames. */
export const LOGGED_STACK_MAX = 8_000;

/** How much of a cause's message a wrapper has to repeat to be taken for quoting it. */
const QUOTED_OPENING = 80;

/**
 * An error whose message quotes what must stay out of a log (a model
 * provider's answer, which can echo the prompt) says here what a log may hold
 * instead.
 */
export interface LogTextSource {
  logText(): string;
}

/**
 * The classes of SQLSTATE whose message names tables, columns and constraints
 * or the server's own state. Any other class can quote a bound value: a cast
 * error (22P02) repeats the text it refused.
 */
const VALUE_FREE_SQLSTATE = /^(?:08|23|25|40|42|53|55|57|58)/;

/**
 * What a log line says of a caught value: its message, capped, unless the
 * message is of a kind that quotes data. Such an error is named by its code
 * or its kind. Never throws: the exception filter calls it before it has
 * answered the request.
 *
 * For a log only. What a person or a stored row is told of a failure is
 * decided by whoever writes that.
 */
export function loggedError(error: unknown): string {
  return readable(() =>
    boundLogText(String(error instanceof Error ? cleanMessageOf(error) : error), LOGGED_ERROR_MAX),
  );
}

/**
 * The stack a log line carries, its message put through {@link loggedError}:
 * a stack opens with the message, so logging it as is undoes the cleaning.
 */
export function loggedStack(error: unknown): string {
  return readable(() => {
    if (!(error instanceof Error) || !error.stack) return loggedError(error);
    const said = loggedError(error);
    if (said === error.message && error.stack.includes(said)) {
      return boundLogText(error.stack, LOGGED_STACK_MAX);
    }
    const frames = framesOf(error.stack, String(error.message));
    return boundLogText(`${error.name}: ${said}${frames}`, LOGGED_STACK_MAX);
  });
}

/** `read`'s text, or a fixed one for a thrown value that throws when it is read. */
function readable(read: () => string): string {
  try {
    return read();
  } catch {
    return 'unreadable error';
  }
}

/** `text`, cut at `max` characters with an ellipsis; never through a surrogate pair. */
export function boundLogText(text: string, max: number = LOGGED_ERROR_MAX): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '')}…`;
}

function cleanMessageOf(error: Error): string {
  return ownTextOf(error) ?? quotedCauseOf(error) ?? error.message;
}

/** What a log says of an error whose own message must not be in it, or null when the message may. */
function ownTextOf(error: Error): string | null {
  if (hasLogText(error)) return error.logText();
  // A refused connection to a name with two addresses has a code and no message.
  if (!error.message) return String((error as { code?: unknown }).code ?? error.name);
  const sqlState = sqlStateOf(error);
  if (sqlState && !VALUE_FREE_SQLSTATE.test(sqlState)) return `database error ${sqlState}`;
  // `JSON.parse` quotes the text it could not read.
  if (error instanceof SyntaxError && /\bJSON\b/.test(error.message)) return 'invalid JSON';
  return null;
}

function hasLogText(error: Error): error is Error & LogTextSource {
  return typeof (error as Partial<LogTextSource>).logText === 'function';
}

/**
 * The SQLSTATE of a Postgres error, or of a TypeORM one, which copies the
 * driver's fields. `severity` tells it from a Node code of five letters (`EPIPE`).
 */
function sqlStateOf(error: Error): string | null {
  const { code, severity } = error as { code?: unknown; severity?: unknown };
  return typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) && typeof severity === 'string'
    ? code
    : null;
}

/**
 * The clean text of the cause, at any depth, whose message this error repeats,
 * directly or through a wrapper between them, or null when it repeats none
 * that needed cleaning. The opening is compared, since a wrapper may cut what
 * it repeats. A chain that comes back to an error in it ends there.
 */
function quotedCauseOf(error: Error): string | null {
  const seen = new Set<unknown>([error]);
  let quotes = false;
  let { cause } = error;
  while (cause instanceof Error && !seen.has(cause)) {
    seen.add(cause);
    quotes ||=
      cause.message !== '' && error.message.includes(cause.message.slice(0, QUOTED_OPENING));
    const said = quotes && cause.message ? ownTextOf(cause) : null;
    if (said !== null) return said;
    ({ cause } = cause);
  }
  return null;
}

/** What follows the message in a stack, or nothing when the message is not in it as thrown. */
function framesOf(stack: string, message: string): string {
  const at = message ? stack.indexOf(message) : stack.indexOf('\n    at ');
  return at === -1 ? '' : stack.slice(at + message.length);
}
