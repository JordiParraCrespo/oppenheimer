#!/usr/bin/env node
/**
 * Turns the App Store Connect key the runner's release signs with, the JSON
 * `rcodesign encode-app-store-connect-api-key` writes, into the `.p8` file and
 * the variables electron-builder notarizes with.
 *
 *   NOTARY_KEY=<the JSON> node scripts/desktop/notary-key.mjs <path to write the .p8>
 *
 * Prints the variables as `NAME=value` lines, for $GITHUB_ENV. None is secret:
 * the private key is only in the file.
 */
import { writeFileSync } from 'node:fs';

const PEM_LINE_LENGTH = 64;

const [path] = process.argv.slice(2);
if (!path || !process.env.NOTARY_KEY) {
  console.error('error: set NOTARY_KEY and pass the path to write the .p8 to');
  process.exit(1);
}
const { issuer_id: issuer, key_id: id, private_key: key } = JSON.parse(process.env.NOTARY_KEY);
if (!issuer || !id || !key) {
  console.error('error: NOTARY_KEY is not the JSON of rcodesign encode-app-store-connect-api-key');
  process.exit(1);
}
const lines = key.replace(/\s+/g, '').match(new RegExp(`.{1,${PEM_LINE_LENGTH}}`, 'g'));
writeFileSync(
  path,
  `-----BEGIN PRIVATE KEY-----\n${lines.join('\n')}\n-----END PRIVATE KEY-----\n`,
  { mode: 0o600 },
);
console.log(`APPLE_API_KEY=${path}\nAPPLE_API_KEY_ID=${id}\nAPPLE_API_ISSUER=${issuer}`);
