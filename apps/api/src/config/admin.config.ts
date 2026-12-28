import { registerAs } from '@nestjs/config';

/**
 * How the admin module does its work. Set in code, with no environment
 * variable: it tunes a query, and a deployment has no reason to choose it.
 */
export const adminConfig = registerAs('admin', () => ({
  /** Session rows read at a time when an account's sessions are listed whole; every page is read. */
  sessionPageSize: 500,
}));
