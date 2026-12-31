import { MAIL_ORGANIZE_MAX } from '@oppenheimer/shared';

/** Whether one call names more threads and messages than it may change, the two counted together. */
export function organizesTooMany(count: number): boolean {
  return count > MAIL_ORGANIZE_MAX;
}
