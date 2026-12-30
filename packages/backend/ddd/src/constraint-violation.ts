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

/** Reads the driver's own error, which TypeORM hands over bare or as a `QueryFailedError`'s `driverError`. */
function violationOf(error: unknown, code: string): string | null {
  if (!isRecord(error)) return null;
  const driver = isRecord(error.driverError) ? error.driverError : error;
  return driver.code === code && typeof driver.constraint === 'string' ? driver.constraint : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
