import { wallTimeAt } from '@oppenheimer/shared/automations';

const pad2 = (value: number) => String(value).padStart(2, '0');

/** The `YYYY-MM-DD` local date of an instant in a zone. */
export function localDate(at: number, timeZone: string): string {
  const wall = wallTimeAt(at, timeZone);
  return `${wall.year}-${pad2(wall.month)}-${pad2(wall.day)}`;
}
