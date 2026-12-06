// The App Store Connect Apple ID that non-interactive `eas submit` needs. EAS
// reads it only from `submit.production.ios.ascAppId` in `eas.json` (it does
// not interpolate env vars), so when it is supplied as APPLE_ASC_APP_ID instead
// of committed, `write` puts it there before a submit.
//
//   node scripts/asc-app-id.mjs check  fail unless a numeric id is available
//   node scripts/asc-app-id.mjs write  also write it into eas.json if missing
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The committed id wins over APPLE_ASC_APP_ID; either must be numeric.
 * @param {any} eas parsed eas.json
 * @param {Record<string, string | undefined>} env
 * @returns {string | null}
 */
export function resolveAscAppId(eas, env) {
  const id = String(eas?.submit?.production?.ios?.ascAppId ?? env.APPLE_ASC_APP_ID ?? '').trim();
  return /^\d+$/.test(id) ? id : null;
}

/**
 * @param {any} eas parsed eas.json
 * @param {string} id
 */
export function withAscAppId(eas, id) {
  const production = eas.submit?.production ?? {};
  return {
    ...eas,
    submit: {
      ...eas.submit,
      production: { ...production, ios: { ...production.ios, ascAppId: id } },
    },
  };
}

function main() {
  const mode = process.argv[2];
  if (mode !== 'check' && mode !== 'write') {
    console.error('usage: asc-app-id.mjs check|write [eas.json]');
    process.exit(2);
  }
  const file = process.argv[3] ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'eas.json');
  const eas = JSON.parse(readFileSync(file, 'utf8'));
  const id = resolveAscAppId(eas, process.env);
  if (!id) {
    console.error(
      'Set APPLE_ASC_APP_ID (numeric App Store Connect Apple ID) or commit submit.production.ios.ascAppId in apps/mobile/eas.json.',
    );
    process.exit(1);
  }
  if (mode === 'write' && eas.submit?.production?.ios?.ascAppId !== id) {
    writeFileSync(file, `${JSON.stringify(withAscAppId(eas, id), null, 2)}\n`);
  }
}

// Real paths: through a symlinked checkout the two differ, and a skipped check
// would pass a release it should stop.
if (
  process.argv[1] &&
  realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])
) {
  main();
}
