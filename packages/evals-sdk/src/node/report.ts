import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Writes `data` to `<dir>/reports/<now>.json` and says where. */
export function writeReport(dir: string, data: unknown): string {
  mkdirSync(join(dir, 'reports'), { recursive: true });
  const report = join(dir, 'reports', `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(report, `${JSON.stringify(data, null, 2)}\n`);
  return report;
}
