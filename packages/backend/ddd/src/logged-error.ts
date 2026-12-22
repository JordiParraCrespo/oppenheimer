/** The most characters of a fault's own message one log field holds. */
const LOGGED_ERROR_MAX = 500;

/** The most characters of a stack one log line holds: some forty frames. */
export const LOGGED_STACK_MAX = 8_000;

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
 * or its kind.
 *
 * For a log only. What a person or a stored row is told of a failure is
 * decided by whoever writes that.
 */
export function loggedError(error: unknown): string {
  return boundLogText(
    error instanceof Error ? safeMessageOf(error) : String(error),
    LOGGED_ERROR_MAX,
  );
}

/**
 * The stack a log line carries, its message put through {@link loggedError}:
 * a stack opens with the message, so logging it as is undoes the cleaning.
 */
export function loggedStack(error: unknown): string {
  if (!(error instanceof Error) || !error.stack) return loggedError(error);
  const said = loggedError(error);
  if (said === error.message) return boundLogText(error.stack, LOGGED_STACK_MAX);
  const frames = framesOf(error.stack, String(error.message));
  return boundLogText(`${error.name}: ${said}${frames}`, LOGGED_STACK_MAX);
}

/** `text`, cut at `max` characters with an ellipsis; never through a surrogate pair. */
export function boundLogText(text: string, max: number = LOGGED_ERROR_MAX): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '')}…`;
}

/** Never throws: the exception filter calls it before it has answered the request. */
function safeMessageOf(error: Error): string {
  try {
    return String(cleanMessageOf(error));
  } catch {
    return 'unreadable error';
  }
}

function cleanMessageOf(error: Error): string {
  if (hasLogText(error)) return error.logText();
  // A refused connection to a name with two addresses has a code and no message.
  if (!error.message) return String((error as { code?: unknown }).code ?? error.name);
  const sqlState = sqlStateOf(error) ?? wrappedSqlStateOf(error);
  if (sqlState && !VALUE_FREE_SQLSTATE.test(sqlState)) return `database error ${sqlState}`;
  // `JSON.parse` quotes the text it could not read.
  if (error instanceof SyntaxError && /\bJSON\b/.test(error.message)) return 'invalid JSON';
  return error.message;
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

/** The SQLSTATE of the database error this one repeats the message of, as a repository's wrapper does. */
function wrappedSqlStateOf(error: Error): string | null {
  const { cause } = error;
  return cause instanceof Error && cause.message !== '' && error.message.includes(cause.message)
    ? (sqlStateOf(cause) ?? wrappedSqlStateOf(cause))
    : null;
}

/** What follows the message in a stack, or nothing when the message is not in it as thrown. */
function framesOf(stack: string, message: string): string {
  const at = message ? stack.indexOf(message) : stack.indexOf('\n    at ');
  return at === -1 ? '' : stack.slice(at + message.length);
}
