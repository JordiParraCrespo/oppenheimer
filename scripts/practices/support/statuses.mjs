/** Each HTTP status by the two ways code writes it, `404` and `HttpStatus.NOT_FOUND`, with its number. */
import { STATUS_CODES } from 'node:http';

export const STATUSES = new Map(
  Object.entries(STATUS_CODES).flatMap(([status, phrase]) => [
    [status, Number(status)],
    [`HttpStatus.${phrase.toUpperCase().replaceAll(/\W/g, '_')}`, Number(status)],
  ]),
);
