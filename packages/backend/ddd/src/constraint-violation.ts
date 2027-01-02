/** Postgres' SQLSTATE codes for a write a constraint refused. */
const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';

/**
 * The unique constraint or index a refused write broke, as Postgres names it;
 * null when the write failed for any other reason. A repository compares it
 * with the one name it expects and rethrows the rest: a table can break a
 * second constraint, and that one is another answer or a bug.
 *
 * ```ts
 * if (uniqueViolationOf(error) === 'UQ_user_username') return 'taken';
 * throw error;
 * ```
 */
export function uniqueViolationOf(error: unknown): string | null {
  return violationOf(error, UNIQUE_VIOLATION);
}

/** `uniqueViolationOf` for a foreign key: the row a write points at is not there. */
export function foreignKeyViolationOf(error: unknown): string | null {
  return violationOf(error, FOREIGN_KEY_VIOLATION);
}

/** SQLSTATE classes of a statement Postgres read and refused: a value, a constraint, a name in it. */
const REFUSED_CLASSES = ['22', '23', '42'];

/**
 * Whether Postgres read the statement and refused it, so the same one is refused
 * again. A connection that was refused or lost, a server that is starting or
 * stopping, a deadlock and a serialization failure are not: those are worth another try.
 */
export function isRefusedStatement(error: unknown): boolean {
  const code = driverErrorOf(error)?.code;
  return (
    typeof code === 'string' && code.length === 5 && REFUSED_CLASSES.includes(code.slice(0, 2))
  );
}

function violationOf(error: unknown, code: string): string | null {
  const driver = driverErrorOf(error);
  if (!driver) return null;
  return driver.code === code && typeof driver.constraint === 'string' ? driver.constraint : null;
}

/** The driver's own error, which TypeORM hands over bare or as a `QueryFailedError`'s `driverError`. */
function driverErrorOf(error: unknown): Record<string, unknown> | null {
  if (!isRecord(error)) return null;
  return isRecord(error.driverError) ? error.driverError : error;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
