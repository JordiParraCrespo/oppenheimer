/** The most characters of a fault's own message one log field holds. */
const LOGGED_ERROR_MAX = 500;

/** The most characters of a stack one log line holds: some forty frames. */
export const LOGGED_STACK_MAX = 8_000;

/** How much of a cause's message a wrapper has to repeat to be taken for quoting it. */
const QUOTED_OPENING = 80;

/** How many errors of a chain of causes are read, the first included. */
const CHAIN_MAX = 50;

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

/** A cause's message as a wrapper would repeat it, and what a log says instead. */
interface CleanedText {
  opening: string;
  said: string;
}

/**
 * An error's own clean text, or that of the nearest cause it repeats. Causes
 * are read from the far end of the chain, so a wrapper that repeats a wrapper
 * is cleaned as well; one that cannot be read leaves the others as they are.
 */
function cleanMessageOf(error: Error): string {
  const cleaned: CleanedText[] = [];
  for (const cause of causesOf(error).reverse()) {
    try {
      const message = String(cause.message);
      const said = textOf(cause, message, cleaned);
      if (message && said !== message) {
        cleaned.unshift({ opening: message.slice(0, QUOTED_OPENING), said });
      }
    } catch {}
  }
  return textOf(error, String(error.message), cleaned);
}

function textOf(error: Error, message: string, cleaned: readonly CleanedText[]): string {
  const quoted = cleaned.find(({ opening }) => message.includes(opening));
  return ownTextOf(error) ?? quoted?.said ?? message;
}

/** An error's causes, each once: an error can be its own cause, or its cause's. */
function causesOf(error: Error): Error[] {
  const chain = new Set<Error>([error]);
  try {
    let link = error.cause;
    while (link instanceof Error && !chain.has(link) && chain.size < CHAIN_MAX) {
      chain.add(link);
      link = link.cause;
    }
  } catch {
    // What was read before the cause that throws still counts.
  }
  return [...chain].slice(1);
}

/**
 * The error at the bottom of `error`'s causes, as far as a chain is read
 * (`CHAIN_MAX`); null when it has no cause but itself.
 */
export function rootCauseOf(error: unknown): Error | null {
  return error instanceof Error ? (causesOf(error).at(-1) ?? null) : null;
}

/** What stands for a message that is empty or of a kind that quotes data; null for any other. */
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

/** What follows the message in a stack, or nothing when the message is not in it as thrown. */
function framesOf(stack: string, message: string): string {
  const at = message ? stack.indexOf(message) : stack.indexOf('\n    at ');
  return at === -1 ? '' : stack.slice(at + message.length);
}
