import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import pkg from '../package.json';

/**
 * Release readiness of `app.config.ts` for TestFlight and EAS Build.
 *
 * The regressions:
 * - `version` hardcoded in `app.config.ts` drifted behind `package.json`, so
 *   bumping the package for a release still built the old marketing version.
 * - Missing `ITSAppUsesNonExemptEncryption: false` stalled every TestFlight
 *   build behind App Store Connect's manual export compliance prompt.
 * - A missing or alpha-channel iOS app icon causes App Store Connect to reject
 *   the uploaded `.ipa`.
 */

const MANAGED_ENV = [
  'EAS_PROJECT_ID',
  'EXPO_OWNER',
  'MOBILE_IOS_BUNDLE_ID',
  'MOBILE_ANDROID_PACKAGE',
] as const;

const savedEnv = new Map<string, string | undefined>(
  MANAGED_ENV.map((key) => [key, process.env[key]]),
);

vi.mock('@oppenheimer/env', () => ({ loadEnv: vi.fn() }));

async function loadConfig() {
  vi.resetModules();
  return (await import('../app.config')).default;
}

afterEach(() => {
  for (const key of MANAGED_ENV) {
    const previous = savedEnv.get(key);
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  }
});

describe('app.config.ts TestFlight readiness', () => {
  it('tracks package.json version and skips manual TestFlight export compliance', async () => {
    const config = await loadConfig();

    expect(config.version).toBe(pkg.version);
    expect(config.ios?.infoPlist?.ITSAppUsesNonExemptEncryption).toBe(false);
  });

  it('ships an opaque 1024x1024 PNG as the iOS app icon', async () => {
    const config = await loadConfig();
    expect(config.icon).toBe('./assets/icon.png');

    const iconPath = resolve(__dirname, '..', './assets/icon.png');
    const png = readFileSync(iconPath);
    // PNG signature (8 bytes) + IHDR length/type (8 bytes) → width, height, bit depth, color type.
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(png.readUInt32BE(16)).toBe(1024);
    expect(png.readUInt32BE(20)).toBe(1024);
    // Color type 2 is 8-bit RGB with no alpha channel (App Store Connect rejects RGBA icons).
    expect(png[25]).toBe(2);
  });

  it('forwards EAS project and bundle identifier overrides while ignoring blank values', async () => {
    process.env.MOBILE_IOS_BUNDLE_ID = 'dev.example.oppenheimer';
    process.env.MOBILE_ANDROID_PACKAGE = 'dev.example.oppenheimer';
    process.env.EAS_PROJECT_ID = '11111111-2222-3333-4444-555555555555';
    process.env.EXPO_OWNER = 'example-org';

    const configured = await loadConfig();
    expect(configured.ios?.bundleIdentifier).toBe('dev.example.oppenheimer');
    expect(configured.android?.package).toBe('dev.example.oppenheimer');
    expect(configured.owner).toBe('example-org');
    expect(configured.extra?.eas?.projectId).toBe('11111111-2222-3333-4444-555555555555');

    process.env.MOBILE_IOS_BUNDLE_ID = '   ';
    process.env.EAS_PROJECT_ID = '   ';
    process.env.EXPO_OWNER = '';

    const fallback = await loadConfig();
    expect(fallback.ios?.bundleIdentifier).toBe('com.oppenheimer.app');
    expect(fallback.owner).toBeUndefined();
    expect(fallback.extra).toBeUndefined();
  });
});
