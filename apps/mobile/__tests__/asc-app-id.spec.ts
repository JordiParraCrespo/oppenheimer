import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The App Store Connect Apple ID that the release workflow's non-interactive
 * `eas submit` needs, from `eas.json` or APPLE_ASC_APP_ID.
 *
 * The regressions:
 * - Without a numeric id, `eas submit --non-interactive` aborts only after a
 *   full EAS build; `check` must refuse before the build starts.
 * - EAS does not read the id from env, so an id supplied only as
 *   APPLE_ASC_APP_ID never reached the submit unless `write` put it into
 *   `eas.json`, without dropping the rest of the file.
 */

const SCRIPT = resolve(__dirname, '../scripts/asc-app-id.mjs');

function run(mode: 'check' | 'write', eas: unknown, env: Record<string, string> = {}) {
  const file = join(mkdtempSync(join(tmpdir(), 'asc-app-id-')), 'eas.json');
  writeFileSync(file, `${JSON.stringify(eas, null, 2)}\n`);
  const { APPLE_ASC_APP_ID: _drop, ...base } = process.env;
  const result = spawnSync(process.execPath, [SCRIPT, mode, file], {
    env: { ...base, ...env },
    encoding: 'utf8',
  });
  return { status: result.status, eas: JSON.parse(readFileSync(file, 'utf8')) };
}

const EAS = { cli: { appVersionSource: 'remote' }, submit: { production: {} } };

describe('asc-app-id', () => {
  it('refuses before a build when no numeric id is committed or set', () => {
    expect(run('check', EAS).status).toBe(1);
    expect(run('check', EAS, { APPLE_ASC_APP_ID: 'my-app' }).status).toBe(1);
  });

  it('writes an id given only as APPLE_ASC_APP_ID into eas.json, keeping the rest', () => {
    const { status, eas } = run('write', EAS, { APPLE_ASC_APP_ID: ' 6740000000 ' });

    expect(status).toBe(0);
    expect(eas.submit.production.ios.ascAppId).toBe('6740000000');
    expect(eas.cli).toEqual(EAS.cli);
  });

  it('keeps a committed id over APPLE_ASC_APP_ID', () => {
    const committed = { ...EAS, submit: { production: { ios: { ascAppId: '1111111111' } } } };
    const { status, eas } = run('write', committed, { APPLE_ASC_APP_ID: '2222222222' });

    expect(status).toBe(0);
    expect(eas.submit.production.ios.ascAppId).toBe('1111111111');
  });
});
